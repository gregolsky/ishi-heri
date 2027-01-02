/**
 * One word per level, in level order: typed on the title menu to start there, shown on the stats screen after the level before.
 * shortcut: the words ship in the client, so anyone can read them; fine for a save word, add a server if it ever guards anything.
 */
export const LEVEL_CODES = [
  // the weather levels (06b, 12b, 18b, 24b, 29b) were slotted in later, the caves (31 to 37) came last: every word opens the same map as ever
  'GRUNT', 'PEBBLE', 'EMBER', 'TUSK', 'FERN', 'CLUB', 'THUNDER',
  'MAMMOTH', 'SPEAR', 'FLINT', 'BOULDER', 'DRUM', 'TORCH', 'MONSOON',
  'ANTLER', 'GECKO', 'CHISEL', 'BISON', 'NUGGET', 'SLATE', 'DUSTER',
  'CLAM', 'HEARTH', 'TOTEM', 'WOOLLY', 'OCHRE', 'BONFIRE', 'FROST',
  'MOSSY', 'GOURD', 'SABRE', 'DODO', 'GRAVEL', 'CINDER', 'TARPIT',
  'LANTERN', 'PILLAR', 'GLOOM', 'CRYSTAL', 'SPIDER', 'FLOOD', 'QUARTZ',
];

/** The level index (from 0) a typed word opens, any case, spaces around ignored; null for a word that is not one. */
export function levelByCode(text: string): number | null {
  const i = LEVEL_CODES.indexOf(text.trim().toUpperCase());
  return i < 0 ? null : i;
}
