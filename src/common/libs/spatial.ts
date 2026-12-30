/**
 * Spatial values as text (WKT), as every tool shows them: `POINT(1.5 -2)`, with their reference system before it where they
 * have one (`SRID=4326;POINT(9.19 45.46)`). The objects of the drivers don't tell it, nor a line from a list of points.
 */
import type { Geometry, Position } from 'geojson';

/** Numbers of a point (2, or up to 4 in SQL Server), points, lists of them; geometries of a collection */
interface Shape { type: string; coordinates?: unknown[]; geometries?: Shape[] }
export interface SpatialText { srid: number | null; wkt: string }

const TYPES = ['POINT', 'LINESTRING', 'POLYGON', 'MULTIPOINT', 'MULTILINESTRING', 'MULTIPOLYGON', 'GEOMETRYCOLLECTION'];
const NAMES = ['Point', 'LineString', 'Polygon', 'MultiPoint', 'MultiLineString', 'MultiPolygon', 'GeometryCollection'] as const;
/** Lists inside a value of each type */
const DEPTHS = [0, 1, 2, 1, 2, 3];

const SPATIAL_TEXT = new RegExp(`^\\s*(?:SRID=(\\d+);)?\\s*((?:${TYPES.join('|')}|GEOMCOLLECTION|CIRCULARSTRING|COMPOUNDCURVE|CURVEPOLYGON|FULLGLOBE)\\b[\\w\\s.,()+-]*)$`, 'i');

/** The parts of a text that can be a spatial value, null for any other text */
export function splitSpatialText (text: string): SpatialText | null {
   const match = SPATIAL_TEXT.exec(text);
   return match ? { srid: match[1] === undefined ? null : Number(match[1]), wkt: match[2].trim() } : null;
}

export const spatialText = (wkt: string, srid: number) => srid ? `SRID=${srid};${wkt}` : wkt;

/** Number of a coordinate, with all its digits */
export const coordinate = (value: number) => Object.is(value, -0) ? '-0' : String(value);

const list = (value: unknown, depth: number): string => depth
   ? `(${(value as unknown[]).map(item => list(item, depth - 1)).join(',')})`
   : (value as number[]).map(coordinate).join(' ');

function shapeText ({ type, coordinates, geometries }: Shape): string {
   if (geometries) return `${type}${geometries.length ? `(${geometries.map(shapeText).join(',')})` : ' EMPTY'}`;
   if (type === 'POINT') return `POINT(${list(coordinates, 0)})`;
   if (type === 'MULTIPOINT') return `MULTIPOINT(${coordinates.map(point => `(${list(point, 0)})`).join(',')})`;
   return `${type}${list(coordinates, DEPTHS[TYPES.indexOf(type)])}`;
}

/** A value of MySQL and MariaDB as they store it: SRID, then its WKB. Null for what they don't have today */
export function readMySQLSpatial (bytes: Buffer): string | null {
   let offset = 4;
   let isLittle = true;
   const integer = () => {
      offset += 4;
      return isLittle ? bytes.readUInt32LE(offset - 4) : bytes.readUInt32BE(offset - 4);
   };
   const double = () => {
      offset += 8;
      return isLittle ? bytes.readDoubleLE(offset - 8) : bytes.readDoubleBE(offset - 8);
   };
   const read = (depth: number): unknown[] => {
      if (!depth) return [double(), double()];
      const items: unknown[] = [];
      for (let i = integer(); i > 0; i--) items.push(read(depth - 1));
      return items;
   };
   const shape = (): Shape => {
      isLittle = bytes.readUInt8(offset++) === 1;
      const code = integer();
      if (code < 1 || code > 7) throw new Error('Unknown spatial type');
      const type = TYPES[code - 1];
      if (code < 4) return { type, coordinates: read(DEPTHS[code - 1]) };
      const parts: Shape[] = [];
      for (let i = integer(); i > 0; i--) parts.push(shape());
      return code === 7 ? { type, geometries: parts } : { type, coordinates: parts.map(part => part.coordinates) };
   };

   try {
      const value = shape();
      return offset === bytes.length ? spatialText(shapeText(value), bytes.readUInt32LE(0)) : null;
   }
   catch {
      return null;
   }
}

/** WKT of plain shapes, null when it's not valid (or has curves) */
function parseShape (wkt: string): Shape | null {
   const tokens = wkt.toUpperCase().match(/[A-Z]+|[+-]?(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?|\S/g) ?? [];
   let i = 0;
   const expect = (token: string) => {
      if (tokens[i++] !== token) throw new Error('Invalid WKT');
   };
   const point = () => {
      const numbers: number[] = [];
      for (; i < tokens.length && !/^[,()]$/.test(tokens[i]); i++) numbers.push(tokens[i] === 'NULL' ? NaN : Number(tokens[i]));
      if (numbers.length < 2 || numbers.slice(0, 2).some(number => !Number.isFinite(number))) throw new Error('Invalid WKT');
      return numbers;
   };
   const items = <T>(item: () => T) => {
      const all: T[] = [];
      if (tokens[i] === 'EMPTY') {
         i++;
         return all;
      }
      expect('(');
      do all.push(item()); while (tokens[i] === ',' && ++i);
      expect(')');
      return all;
   };
   const nested = (depth: number): unknown[] => depth ? items(() => nested(depth - 1)) : point();
   const shape = (): Shape => {
      const type = tokens[i] === 'GEOMCOLLECTION' ? 'GEOMETRYCOLLECTION' : tokens[i];
      i++;
      if (type === 'GEOMETRYCOLLECTION') return { type, geometries: items(shape) };
      if (type === 'POINT') return { type, coordinates: items(point)[0] ?? [] };
      if (type === 'MULTIPOINT') return { type, coordinates: items(() => tokens[i] === '(' ? items(point)[0] : point()) }; // MULTIPOINT(0 0,1 2) too
      if (!TYPES.includes(type)) throw new Error('Invalid WKT');
      return { type, coordinates: nested(DEPTHS[TYPES.indexOf(type)]) };
   };

   try {
      const value = shape();
      return i === tokens.length ? value : null;
   }
   catch {
      return null;
   }
}

/** The bytes MySQL and MariaDB store for a spatial text: the same on every version, with no order of the axes to choose. Null if not valid */
export function mysqlSpatialBytes ({ srid, wkt }: SpatialText): Buffer | null {
   const value = parseShape(wkt);
   if (!value) return null;

   const integer = (number: number) => {
      const bytes = Buffer.alloc(4);
      bytes.writeUInt32LE(number);
      return bytes;
   };
   const write = (coordinates: unknown[], depth: number): Buffer => {
      if (depth) return Buffer.concat([integer(coordinates.length), ...coordinates.map(item => write(item as unknown[], depth - 1))]);
      if (coordinates.length !== 2) throw new Error('Only two coordinates');
      const bytes = Buffer.alloc(16);
      coordinates.forEach((number, i) => bytes.writeDoubleLE(number as number, i * 8));
      return bytes;
   };
   const shape = ({ type, coordinates, geometries }: Shape): Buffer => {
      const code = TYPES.indexOf(type) + 1;
      const parts = geometries ?? (code > 3 ? coordinates.map(part => ({ type: TYPES[code - 4], coordinates: part as unknown[] })) : null);
      return Buffer.concat([Buffer.from([1]), integer(code), ...parts ? [integer(parts.length), ...parts.map(shape)] : [write(coordinates, DEPTHS[code - 1])]]);
   };

   try {
      return Buffer.concat([integer(srid ?? 0), shape(value)]);
   }
   catch {
      return null;
   }
}

/** Value of a cell for the map: a spatial text, or a point as the driver of PostgreSQL gives it. Null if there is nothing to draw */
export function spatialGeoJson (value: unknown): Geometry | null {
   if (value && typeof value === 'object') {
      const { x, y } = value as Record<string, unknown>;
      return typeof x === 'number' && typeof y === 'number' ? { type: 'Point', coordinates: [x, y] } : null;
   }

   const text = typeof value === 'string' ? splitSpatialText(value) : null;
   const convert = ({ type, coordinates, geometries }: Shape): Geometry => geometries
      ? { type: 'GeometryCollection', geometries: geometries.map(convert) }
      : { type: NAMES[TYPES.indexOf(type)], coordinates: coordinates as Position[] } as Geometry;
   const shape = text && parseShape(text.wkt);
   const isEmpty = shape && !(shape.geometries ?? shape.coordinates).length;
   return shape && !isEmpty ? convert(shape) : null;
}
