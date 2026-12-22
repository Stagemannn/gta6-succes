// Récupère les succès GTA 6 (les tiens + ceux des amis de VS_GAMERTAGS) via OpenXBL et écrit xbox.json (lu par index.html).
import { readFileSync, writeFileSync } from 'node:fs';

const KEY = process.env.OPENXBL_KEY?.trim();
if (!KEY) { console.log('Secret OPENXBL_KEY pas encore enregistré : rien à faire.'); process.exit(0); }
const api = async (p, body) => {
  const r = await fetch('https://api.xbl.io' + p, { headers: { 'X-Authorization': KEY, Accept: 'application/json', 'Accept-Language': 'en-US', ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { method: 'POST', body: JSON.stringify(body) }) });
  if (!r.ok) throw new Error(`${p} -> HTTP ${r.status} ${await r.text()}`);
  const j = await r.json();
  return j.content ?? j; // OpenXBL enveloppe la réponse Xbox dans « content »
};
const setting = (u, k) => u?.settings?.find(s => s.id === k)?.value;
// le mode « Padding » de Xbox répond 400 sans taille, et sinon rapetisse l'image dans un cadre gris : on le retire
const fixPic = v => { if (!v) return null; v = v.replace(/&(mode|background)=[^&]*/gi, ''); return /[?&]w=/.test(v) ? v : v + '&w=424&h=424'; };
const pic = u => fixPic(setting(u, 'GameDisplayPicRaw'));

let prev = {};
try { prev = JSON.parse(readFileSync('xbox.json', 'utf8')); } catch {}
const before = gt => (prev.players || []).find(p => p.gamertag === gt);

const th = await api('/v2/titles');
const titles = th.titles || [];
const game = process.env.XBOX_TITLE_ID
  ? { titleId: process.env.XBOX_TITLE_ID, name: 'GTA 6' }
  : titles.find(t => /grand theft auto vi\b|gta vi\b|gta 6/i.test(t.name || ''));
if (!game) { console.error('GTA 6 introuvable dans ton historique de jeux. Titres vus :', titles.slice(0, 10).map(t => t.name)); process.exit(1); }
const me = (await api('/v2/account')).profileUsers?.[0];
const myXuid = th.xuid || me?.id;
if (!myXuid) throw new Error('XUID introuvable');

// got = { "Nom du succès": "date ISO de déblocage" }, prog = { "Nom du succès": % d'avancement } pour les succès en cours
async function achievements(xuid) {
  const res = await api(`/v2/achievements/player/${xuid}/${game.titleId}`);
  const list = Array.isArray(res) ? res : res.achievements || [];
  const got = {};
  const prog = {};
  for (const a of list) {
    if (a.progressState === 'Achieved') got[a.name] = a.progression?.timeUnlocked || null;
    else if (a.progressState === 'InProgress') {
      const r = a.progression?.requirements?.[0], pct = r && +r.target > 0 ? Math.floor(+r.current / +r.target * 100) : 0;
      if (pct > 0) prog[a.name] = Math.min(pct, 99);
    }
  }
  return { total: list.length, got, prog };
}

// hours = heures de jeu entières (à la minute, chaque synchro créerait un commit), found = % véhicules/armes/animaux, chal = % des 80 défis
// une valeur que Xbox ne donne pas garde celle du passage précédent
async function stats(xuid, old) {
  let list = [];
  try {
    const r = await api('/v2/player/stats', { xuids: [xuid], stats: ['MinutesPlayed', 'HeroStat2', 'HeroStat4'].map(name => ({ name, titleId: String(game.titleId) })) });
    list = r.statlistscollection?.[0]?.stats || [];
  } catch (e) { console.error(`Stats du jeu : ${e.message.split(' {')[0]}`); }
  const val = n => { const v = list.find(s => s.name === n)?.value; return v == null ? null : +v; };
  const min = val('MinutesPlayed');
  return { hours: min == null ? old?.hours ?? null : Math.floor(min / 60), found: val('HeroStat2') ?? old?.found ?? null, chal: val('HeroStat4') ?? old?.chal ?? null };
}

const mine = await achievements(myXuid);
const myName = process.env.ME_NAME || setting(me, 'Gamertag') || 'Joueur 1';
// OpenXBL renvoie parfois un profil vide : on garde alors l'image du passage précédent
const players = [{ gamertag: myName, me: true, pic: pic(me) || fixPic(before(myName)?.pic), got: mine.got, prog: mine.prog, ...await stats(myXuid, before(myName)) }];
for (const tag of (process.env.VS_GAMERTAGS || '').split(',').map(s => s.trim()).filter(Boolean)) {
  const gt = tag.split('#')[0]; // pseudo affiché, sans le suffixe #1234
  try {
    // une recherche sur deux répond vide alors que le profil existe : on passe alors à une autre adresse
    const q = encodeURIComponent(tag.replace('#', ''));
    let prof;
    for (const p of ['/v2/friends/search?gt=' + q, '/v2/search/' + q, '/v2/friends/search/' + q]) {
      const r = await api(p).catch(() => ({})), x = r.people?.find(x => x.gamertag === tag.replace('#', ''));
      prof = x ? { id: x.xuid, settings: [{ id: 'Gamertag', value: x.gamertag }, { id: 'GameDisplayPicRaw', value: x.displayPicRaw }] } : r.profileUsers?.[0];
      if (prof?.id) break;
      console.error(`${p.split(q)[0]} : réponse vide`);
    }
    const xuid = prof?.id;
    if (!xuid) throw new Error('gamertag introuvable');
    console.log(`${tag} -> profil Xbox « ${setting(prof, 'Gamertag')} »`);
    const his = await achievements(xuid);
    if (!his.total) console.error(`${gt} : Xbox ne renvoie aucun succès GTA 6 (jeu jamais lancé ou succès masqués par ses paramètres de confidentialité)`);
    players.push({ gamertag: gt, pic: pic(prof) || fixPic(before(gt)?.pic), got: his.got, prog: his.prog, ...await stats(xuid, before(gt)) });
  } catch (e) {
    // profil privé ou gamertag faux : on garde la synchro des autres joueurs
    console.error(`${gt} : ${e.message.split(' {')[0]}`);
    if (before(gt)) players.push(before(gt)); // réponse ratée : on garde ses dernières données
  }
}
for (const p of players) console.log(`${p.gamertag} : ${Object.keys(p.got).length}/${mine.total} succès`);

if (JSON.stringify(prev.players) === JSON.stringify(players)) { console.log('Aucun changement.'); process.exit(0); }
writeFileSync('xbox.json', JSON.stringify({
  updated: new Date().toISOString(), title: game.name, titleId: String(game.titleId), total: mine.total,
  unlocked: Object.keys(mine.got).sort(), players,
}, null, 2) + '\n');
console.log('xbox.json mis à jour.');
