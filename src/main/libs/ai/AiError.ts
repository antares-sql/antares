import { AiErrorCode } from 'common/interfaces/ai';

/** Error of the AI agent integration, with a code the UI turns into specific instructions */
export class AiError extends Error {
   code: AiErrorCode;
   /** Agent process the error refers to, if one was started (logs, tests) */
   pid?: number;

   constructor (code: AiErrorCode, message: string, pid?: number) {
      super(message);
      this.name = 'AiError';
      this.code = code;
      this.pid = pid;
   }
}
