/**
 * node-firebird reads DATE, TIME and TIMESTAMP as JavaScript dates: the ten-thousandths of a second are lost, and a DATE
 * is another day in UTC. Its `typeCast` option comes too late, so here its readers give the text Firebird shows. After an
 * update of the driver valueIntegrity.spec.ts tells if this still works.
 */
import xsqlvar = require('node-firebird/lib/wire/xsqlvar');

/** The numbers in the answer of the server */
interface Reader { readInt (): number; readUInt (): number }

/** Days from 1858-11-17, the first one of Firebird, to 1970-01-01 */
const EPOCH_DAY = 40587;
const DAY_MS = 86400000;

const pad = (n: number, length = 2) => String(n).padStart(length, '0');

export const dayText = (day: number) => new Date((day - EPOCH_DAY) * DAY_MS).toISOString().slice(0, 10);

/** `time`: ten-thousandths of a second from midnight */
export const timeText = (time: number) => {
   const seconds = Math.floor(time / 10000);
   return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}.${pad(time % 10000, 4)}`;
};

/** Before protocol 13 (Firebird 3) a value is followed by a number, not 0 if it's NULL */
const isNull = (data: Reader, lowerV13: boolean) => lowerV13 && !!data.readInt();

/** Before the first query */
export function readExactTimes () {
   // Their types say they give dates
   const readers = xsqlvar as unknown as Record<string, { prototype: { decode: (data: Reader, lowerV13: boolean) => string | null } }>;
   readers.SQLVarDate.prototype.decode = (data: Reader, lowerV13: boolean) => {
      const day = data.readInt();
      return isNull(data, lowerV13) ? null : dayText(day);
   };
   readers.SQLVarTime.prototype.decode = (data: Reader, lowerV13: boolean) => {
      const time = data.readUInt();
      return isNull(data, lowerV13) ? null : timeText(time);
   };
   readers.SQLVarTimeStamp.prototype.decode = (data: Reader, lowerV13: boolean) => {
      const day = data.readInt();
      const time = data.readUInt();
      return isNull(data, lowerV13) ? null : `${dayText(day)} ${timeText(time)}`;
   };
}
