// Quest storage in a local JSON file, for trying the app without Notion.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export function fileStore(file) {
  const load = async () => {
    try { return JSON.parse(await readFile(file, 'utf8')); } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  };
  const save = async (quests) => {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, JSON.stringify(quests, null, 2));
    await rename(`${file}.tmp`, file);
  };
  return {
    list: load,
    get: async (id) => (await load()).find((q) => q.id === id) ?? null,
    async create(fields) {
      const quest = { id: crypto.randomUUID(), ...fields };
      await save([...await load(), quest]);
      return quest;
    },
    async update(id, patch) {
      const quests = await load();
      const quest = Object.assign(quests.find((q) => q.id === id), patch);
      await save(quests);
      return quest;
    },
    remove: async (id) => save((await load()).filter((q) => q.id !== id)),
  };
}
