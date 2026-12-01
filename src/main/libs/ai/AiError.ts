import { AiErrorCode } from 'common/interfaces/ai';

/** Error of the AI agent integration, with a code the UI turns into specific instructions */
export class AiError extends Error {
   code: AiErrorCode;

   constructor (code: AiErrorCode, message: string) {
      super(message);
      this.name = 'AiError';
      this.code = code;
   }
}
