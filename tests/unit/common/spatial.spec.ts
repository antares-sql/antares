import { mysqlSpatialBytes, readMySQLSpatial, spatialGeoJson, splitSpatialText } from 'common/libs/spatial';
import { literalsOf } from 'common/libs/sqlLiterals';
import { describe, expect, it } from 'vitest';

const bytes = (text: string) => mysqlSpatialBytes(splitSpatialText(text));

describe('spatial values as text', () => {
   it.each([
      'POINT(1.5 -2)', 'SRID=4326;POINT(9.191383 45.464211)', 'POINT(-0 1e-7)', 'LINESTRING(0 0,1 1)', 'MULTIPOINT((0 0),(1 1))',
      'POLYGON((0 0,4 0,4 4,0 0),(1 1,2 1,2 2,1 1))', 'MULTILINESTRING((0 0,1 1),(2 2,3 3))', 'MULTIPOLYGON(((0 0,4 0,4 4,0 0)))',
      'SRID=3857;GEOMETRYCOLLECTION(POINT(1 2),GEOMETRYCOLLECTION(LINESTRING(0 0,1 1)))', 'GEOMETRYCOLLECTION EMPTY'
   ])('are the same from the bytes of MySQL and back: %s', text => {
      expect(readMySQLSpatial(bytes(text))).toBe(text);
   });

   it('reads what the user can type', () => {
      expect(readMySQLSpatial(bytes(' multipoint ( 0 0 , 1 1 ) '))).toBe('MULTIPOINT((0 0),(1 1))');
      expect(readMySQLSpatial(bytes('GEOMCOLLECTION(POINT(1 2))'))).toBe('GEOMETRYCOLLECTION(POINT(1 2))');
   });

   it.each(['POINT(1)', 'POINT(1 2 3)', 'POINT(1 2', 'POINT(1 2))', 'POINT(a b)', 'LINESTRING(0 0;1 1)', 'point of view', '', 'POINT(1 2)\'); DROP TABLE t; --'])('writes as a text what is not valid: %s', text => {
      expect(literalsOf('mysql').spatial(text)).toBe(literalsOf('mysql').string(text));
   });

   it('does not guess other bytes', () => {
      expect(readMySQLSpatial(Buffer.from('0000000001ff000000', 'hex'))).toBeNull();
      expect(readMySQLSpatial(Buffer.from([1, 2]))).toBeNull();
   });

   it('are written by SQL Server with their type and reference system', () => {
      const { mssql } = { mssql: literalsOf('mssql') };
      expect(mssql.spatial('POINT(1 2)', 'GEOMETRY')).toBe('geometry::STGeomFromText(N\'POINT(1 2)\', 0)');
      expect(mssql.spatial('POINT(1 2)', 'GEOGRAPHY')).toBe('geography::STGeomFromText(N\'POINT(1 2)\', 4326)');
      expect(mssql.spatial('SRID=4258;POINT(1 2)', 'GEOGRAPHY')).toBe('geography::STGeomFromText(N\'POINT(1 2)\', 4258)');
      expect(mssql.spatial('\'; DROP TABLE t', 'GEOMETRY')).toBe('N\'\'\'; DROP TABLE t\'');
   });

   it('are drawn on the map', () => {
      expect(spatialGeoJson({ x: 1, y: 2 })).toEqual({ type: 'Point', coordinates: [1, 2] });
      expect(spatialGeoJson('SRID=4326;MULTIPOINT((0 0),(1 2))')).toEqual({ type: 'MultiPoint', coordinates: [[0, 0], [1, 2]] });
      expect(spatialGeoJson('GEOMETRYCOLLECTION(POINT(1 2),LINESTRING(0 0,1 1))')).toEqual({
         type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [1, 2] }, { type: 'LineString', coordinates: [[0, 0], [1, 1]] }]
      });
      for (const value of [null, '', '((0,0),(1,1))', 'POLYGON EMPTY', 'CIRCULARSTRING(0 0, 1 1, 2 0)', { x: 'NaN', y: 1 }]) expect(spatialGeoJson(value)).toBeNull();
   });
});
