// Récupère les succès GTA 6 débloqués via OpenXBL et écrit xbox.json (lu par index.html).
import { readFileSync, writeFileSync } from 'node:fs';

const KEY = process.env.OPENXBL_KEY?.trim();
if (!KEY) { console.log('Secret OPENXBL_KEY pas encore enregistré : rien à faire.'); process.exit(0); }
const api = async p => {
  const r = await fetch('https://api.xbl.io' + p, { headers: { 'X-Authorization': KEY, Accept: 'application/json', 'Accept-Language': 'en-US' } });
  if (!r.ok) throw new Error(`${p} -> HTTP ${r.status} ${await r.text()}`);
  const j = await r.json();
  return j.content ?? j; // OpenXBL enveloppe la réponse Xbox dans « content »
};

const th = await api('/v2/titles');
const titles = th.titles || [];
const game = process.env.XBOX_TITLE_ID
  ? { titleId: process.env.XBOX_TITLE_ID, name: 'GTA 6' }
  : titles.find(t => /grand theft auto vi\b|gta vi\b|gta 6/i.test(t.name || ''));
if (!game) { console.error('GTA 6 introuvable dans ton historique de jeux. Titres vus :', titles.slice(0, 10).map(t => t.name)); console.error('Réponse /v2/titles :', JSON.stringify(th).slice(0, 1500)); process.exit(1); }
const xuid = th.xuid || (await api('/v2/account')).profileUsers?.[0]?.id;
if (!xuid) throw new Error('XUID introuvable');

const res = await api(`/v2/achievements/player/${xuid}/${game.titleId}`);
const list = Array.isArray(res) ? res : res.achievements || [];
const unlocked = list.filter(a => a.progressState === 'Achieved').map(a => a.name).sort();
console.log(`${game.name} (${game.titleId}) : ${unlocked.length}/${list.length} succès débloqués`);

let prev = {};
try { prev = JSON.parse(readFileSync('xbox.json', 'utf8')); } catch {}
if (JSON.stringify(prev.unlocked) === JSON.stringify(unlocked)) { console.log('Aucun changement.'); process.exit(0); }
writeFileSync('xbox.json', JSON.stringify({ updated: new Date().toISOString(), title: game.name, titleId: String(game.titleId), total: list.length, unlocked }, null, 2) + '\n');
console.log('xbox.json mis à jour.');
