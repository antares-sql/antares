import { coordinate, spatialText } from 'common/libs/spatial';

/** GEOMETRY and GEOGRAPHY as `mssql` gives them ([MS-SSCLRT]) */
export interface SQLServerSpatial {
   srid: number;
   version: number;
   points: { x: number; y: number; z: number | null; m: number | null; lat?: number; lng?: number }[];
   figures: { attribute: number; pointOffset: number }[];
   shapes: { parentOffset: number; figureOffset: number; type: number }[];
   segments: { type: number }[];
}

const TYPES = [
   null, 'POINT', 'LINESTRING', 'POLYGON', 'MULTIPOINT', 'MULTILINESTRING', 'MULTIPOLYGON', 'GEOMETRYCOLLECTION',
   'CIRCULARSTRING', 'COMPOUNDCURVE', 'CURVEPOLYGON', 'FULLGLOBE'
];

/** Kinds of a figure from the version 2 of the format, that has the curves */
const ARC = 2;
const COMPOSITE = 3;

export const isSpatial = (value: unknown): value is SQLServerSpatial =>
   !!value && typeof value === 'object' && ['srid', 'points', 'figures', 'shapes', 'segments'].every(key => key in value);

/** Text of a spatial value, with the coordinates that the text of the server would round */
export function sqlServerSpatialText ({ srid, version, points, figures, shapes, segments }: SQLServerSpatial): string {
   const pointText = ({ x, y, z, m, lat, lng }: SQLServerSpatial['points'][number]) => {
      const optional = (value: number | null) => value === null || Number.isNaN(value) ? 'NULL' : coordinate(value);
      const numbers = lat === undefined ? [coordinate(x), coordinate(y)] : [coordinate(lng), coordinate(lat)];
      const [hasZ, hasM] = [z, m].map(value => value !== null && !Number.isNaN(value));
      return [...numbers, ...(hasZ || hasM ? [optional(z)] : []), ...(hasM ? [optional(m)] : [])].join(' ');
   };
   const range = (from: number, to: number) => `(${points.slice(from, to).map(pointText).join(', ')})`;

   /** First segment of each figure made of both lines and arcs */
   const segmentOffsets = new Map<number, number>();
   if (version === 2) {
      let segment = 0;
      for (const [i, { attribute, pointOffset }] of figures.entries()) {
         if (attribute !== COMPOSITE) continue;
         segmentOffsets.set(i, segment);
         let left = (figures[i + 1]?.pointOffset ?? points.length) - pointOffset - 1;
         while (left > 0 && segment < segments.length) left -= segments[segment++].type % 2 ? 2 : 1; // An arc has two more points
      }
   }

   /** Parts of a figure with lines and arcs: they share the point where they meet */
   const compositeText = (i: number, from: number, to: number) => {
      const parts: string[] = [];
      let start = from;
      let end = from;
      let kind = 0;
      const close = () => {
         if (end > start) parts.push(`${kind % 2 ? 'CIRCULARSTRING' : ''}${range(start, end + 1)}`);
         start = end;
      };
      for (let segment = segmentOffsets.get(i); end < to - 1; segment++) {
         const { type } = segments[segment];
         if (type > 1) close(); // The first of a new part
         kind = type;
         end += type % 2 ? 2 : 1;
      }
      close();
      return `(${parts.join(', ')})`;
   };

   const figureText = (i: number, isRing = false) => {
      const { attribute, pointOffset } = figures[i];
      const end = figures[i + 1]?.pointOffset ?? points.length;
      if (version === 2 && attribute === COMPOSITE) return `${isRing ? 'COMPOUNDCURVE' : ''}${compositeText(i, pointOffset, end)}`;
      return `${isRing && version === 2 && attribute === ARC ? 'CIRCULARSTRING' : ''}${range(pointOffset, end)}`;
   };

   const shapeText = (i: number, withType = true): string => {
      const { type, figureOffset } = shapes[i];
      const name = withType ? TYPES[type] : '';
      if (type === 11) return 'FULLGLOBE';

      if (type >= 4 && type <= 7) {
         const children = shapes.flatMap((shape, child) => shape.parentOffset === i ? [child] : []);
         return children.length ? `${name}(${children.map(child => shapeText(child, type === 7)).join(', ')})` : `${name} EMPTY`.trim();
      }

      if (figureOffset < 0) return `${name} EMPTY`.trim();
      if (type !== 3 && type !== 10) return `${name}${figureText(figureOffset)}`;
      const next = shapes.slice(i + 1).find(shape => shape.figureOffset >= 0)?.figureOffset ?? figures.length;
      const rings = Array.from({ length: next - figureOffset }, (_, ring) => figureText(figureOffset + ring, type === 10));
      return `${name}(${rings.join(', ')})`;
   };

   return spatialText(shapeText(0), srid);
}
