import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { agentTmpRoot, flatpakSpawnArgs, isFlatpak, parseHostPath } from '../../../src/main/libs/ai/acp/flatpakHost';

describe('flatpak host launch', () => {
   it('detects the sandbox from FLATPAK_ID', () => {
      expect(isFlatpak({ FLATPAK_ID: 'it.fabiodistasio.AntaresSQL' })).toBe(true);
   });

   it('keeps agent folders in the app cache inside Flatpak', () => {
      const cache = path.join('/home/u/.var/app/it.fabiodistasio.AntaresSQL/cache');
      expect(agentTmpRoot({ FLATPAK_ID: 'x', XDG_CACHE_HOME: cache })).toBe(path.join(cache, 'antares-ai'));
   });

   it('reads PATH between the markers, ignoring rc file noise', () => {
      const out = [
         'Welcome!',
         'PATH=/wrong',
         '__ANTARES_HOST_ENV__',
         'HOME=/home/u',
         'PATH=/home/u/.nvm/versions/node/v22/bin:/usr/bin',
         '__ANTARES_HOST_ENV__',
         'bye'
      ].join('\n');
      expect(parseHostPath(out)).toBe('/home/u/.nvm/versions/node/v22/bin:/usr/bin');
   });

   it('returns null without markers', () => {
      expect(parseHostPath('PATH=/usr/bin')).toBeNull();
   });

   it('passes PATH, agent env and arguments to flatpak-spawn', () => {
      const args = flatpakSpawnArgs(
         { id: 'a', name: 'A', command: 'claude-agent-acp', args: ['--x', 'y z'], env: { FOO: 'a=b' } },
         '/home/u/.local/bin/claude-agent-acp',
         '/usr/bin'
      );
      expect(args).toEqual([
         '--host',
         '--watch-bus',
         '--env=PATH=/usr/bin',
         '--env=FOO=a=b',
         '/home/u/.local/bin/claude-agent-acp',
         '--x',
         'y z'
      ]);
   });
});
