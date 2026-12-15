const profile = (id, name, civ, type, cost, power, race, keywords = [], extra = {}) => ({
  id,
  name,
  civ,
  type,
  cost,
  power,
  race,
  keywords,
  ...extra
});

export const ADVANCED_META_CARDS = {
  meta_rz_caddy_beetle: profile(
    'meta_rz_caddy_beetle',
    'Caddy Beetle',
    ['nature'],
    'creature',
    2,
    1000,
    'Giant Insect',
    [],
    { text: 'Opposing cards that limit early free summons are not simulated.' }
  ),
  meta_rz_judgment_kotton: profile(
    'meta_rz_judgment_kotton',
    'Judgment Karma Kotton / Judge Crystal Charger',
    ['light'],
    'creature',
    2,
    2000,
    'Oracle Celes/Humanoid',
    [],
    { text: 'Creature face is playable; the alternate spell face is not simulated.' }
  ),
  meta_rz_pp_p: profile(
    'meta_rz_pp_p',
    'PP-"P"',
    ['nature'],
    'creature',
    3,
    3000,
    'Alien/Hunter/Techno Samurai',
    [],
    { text: 'Its summon restriction and end-of-opponent-turn mana ability are not simulated.' }
  ),
  meta_rz_humpty_lupia: profile(
    'meta_rz_humpty_lupia',
    'Humpty Lupia',
    ['light', 'darkness', 'fire'],
    'creature',
    3,
    3500,
    'Armored Fire Bird',
    [],
    { text: 'Its shield and hand-disruption abilities are not simulated.' }
  ),
  meta_rz_pizzastar: profile(
    'meta_rz_pizzastar',
    'Pizzastar no Antihamut',
    ['light', 'fire', 'nature'],
    'creature',
    3,
    3000,
    'Dreammate',
    [],
    {
      effect: { type: 'drawAndSummon', maxCost: 3, speedAttacker: true, powerBonus: 3000 },
      text: 'On entry, simulator draws one card and summons the first eligible creature from hand; it gets speed attacker and +3000 power this turn.'
    }
  ),
  meta_rz_dograjapanican: profile(
    'meta_rz_dograjapanican',
    'Ranpage no R Dograjapanican',
    ['nature'],
    'creature',
    3,
    3000,
    'Giant/Hyper Beast',
    [],
    { text: 'Shield-to-mana and Hyper Mode abilities are not simulated.' }
  ),
  meta_rz_chakra_delfin: profile(
    'meta_rz_chakra_delfin',
    "Sekai no y Chakra Del-Fin",
    ['light'],
    'creature',
    3,
    4000,
    'Apollonia Dragon/Hyper Beast',
    [],
    { text: 'Shield placement, Z Rush, and Hyper Mode abilities are not simulated.' }
  ),
  meta_rz_magnum: profile(
    'meta_rz_magnum',
    'Tanki Rensha Magnum',
    ['fire'],
    'creature',
    3,
    3000,
    'Outrage',
    [],
    { text: 'Its continuous replacement effect is not simulated.' }
  ),
  meta_rz_asm_radio: profile(
    'meta_rz_asm_radio',
    'Kiyuri no ASM Radio',
    ['nature'],
    'spell',
    4,
    0,
    '',
    [],
    {
      effect: { type: 'summonTop', count: 5, maxCost: 3, maxSummons: 2 },
      text: 'Simulator summons up to two eligible creatures from the top five cards.'
    }
  ),
  meta_rz_red_zone: profile(
    'meta_rz_red_zone',
    'Todoroku Jado Red Zone',
    ['fire'],
    'creature',
    6,
    12000,
    'Sonic Command/Invader',
    ['tripleBreaker'],
    {
      dddCost: 4,
      evolution: { civilizations: ['darkness', 'fire', 'nature'], optional: true },
      effect: { type: 'destroyMinPower' },
      attackEffect: { type: 'destroyMinPower' },
      text: 'G-NEO evolution and triple breaker are modeled. D.D.D. and attack restrictions are not.'
    }
  ),
  meta_rz_kangoku: profile(
    'meta_rz_kangoku',
    'Kangoku Nyudo',
    ['fire'],
    'creature',
    2,
    2000,
    'Demonio/Oni Satsukuni',
    [],
    { text: 'End-of-turn shield-to-hand and Oni Time are not simulated.' }
  ),
  meta_rz_mixel: profile(
    'meta_rz_mixel',
    'Kiseki Mixel / Jamming Chaff',
    ['light'],
    'creature',
    2,
    2000,
    'Metallica',
    [],
    { text: 'Creature face is playable; summon restriction and spell face are not simulated.' }
  ),
  meta_genesis_jasmine_tama: profile(
    'meta_genesis_jasmine_tama',
    'Jasmine no Jiban',
    ['nature'],
    'tamaseed',
    2,
    0,
    'Snow Fairy/Lasters',
    [],
    {
      effect: { type: 'ramp', count: 1, tapped: true },
      text: 'Simulator keeps the Tamaseed in the battle zone and puts the top card into mana tapped.'
    }
  ),
  meta_genesis_strato_bag: profile(
    'meta_genesis_strato_bag',
    'Kukan-gata Mugen Shuno Strato Bag',
    ['nature'],
    'tamaseed',
    2,
    0,
    '',
    [],
    { text: 'Continuous mana replacement effects are not simulated.' }
  ),
  meta_genesis_magic_array: profile(
    'meta_genesis_magic_array',
    'Chiryu-shin no M阵',
    ['water', 'nature'],
    'spell',
    2,
    0,
    '',
    [],
    { text: 'Top-three choice and G-Strike are not simulated.' }
  ),
  meta_genesis_emerald_sea: profile(
    'meta_genesis_emerald_sea',
    'Emeral no Kaigen',
    ['water'],
    'tamaseed',
    3,
    0,
    'Cyber Lord/Lasters',
    [],
    { text: 'Tamaseed is modeled; its entry and evolution abilities are not.' }
  ),
  meta_genesis_great_blue: profile(
    'meta_genesis_great_blue',
    'Great Blue no Kaigen',
    ['water'],
    'tamaseed',
    3,
    0,
    'Poseidia Dragon/Fusioner',
    [],
    { text: 'Tamaseed is modeled; its entry and evolution abilities are not.' }
  ),
  meta_genesis_trap_jiban: profile(
    'meta_genesis_trap_jiban',
    'Trap no Jiban',
    ['nature'],
    'tamaseed',
    3,
    0,
    'Giant/Lasters',
    ['shieldTrigger'],
    { text: 'Tamaseed and shield trigger are modeled; its removal effect is not.' }
  ),
  meta_genesis_parli_tama: profile(
    'meta_genesis_parli_tama',
    'Parli Kishi no Kokoroe',
    ['nature'],
    'tamaseed',
    3,
    0,
    'Jokers/Lasters',
    [],
    { text: 'Tamaseed is modeled; graveyard and evolution abilities are not.' }
  ),
  meta_genesis_hustle_castle: profile(
    'meta_genesis_hustle_castle',
    'Garyuto Dai Nana-so Hustle Castle',
    ['nature'],
    'tamaseed',
    3,
    0,
    '',
    [],
    { text: 'Modeled as a Tamaseed; its G-Castle shield and summon restriction are not.' }
  ),
  meta_genesis_drache: profile(
    'meta_genesis_drache',
    "Soseiryu Drache der'Zen",
    ['light', 'water', 'nature'],
    'creature',
    3,
    3500,
    'Magic Command Dragon',
    [],
    {
      tamaseedCostReduction: 2,
      evolution: { civilizations: ['light', 'water', 'nature'], optional: true },
      text: 'G-NEO evolution and Tamaseed cost reduction are modeled; mana-zone launch is not.'
    }
  ),
  meta_genesis_song: profile(
    'meta_genesis_song',
    '♪Tachiagaru Akuma ni Tenshi Ochiru kana',
    ['water'],
    'spell',
    4,
    0,
    'Magic Song',
    ['shieldTrigger'],
    { text: 'Shield trigger is modeled; its cost-based suppression is not.' }
  ),
  meta_genesis_yobinion: profile(
    'meta_genesis_yobinion',
    'Yobinion Tribe',
    ['nature'],
    'creature',
    4,
    4000,
    'Beast Folk',
    [],
    { text: 'Summoning from mana and Yobinion are not simulated.' }
  ),
  meta_genesis_atlantis: profile(
    'meta_genesis_atlantis',
    'Atlantis no Kaigen',
    ['water'],
    'tamaseed',
    5,
    0,
    'Leviathan/Lasters',
    ['shieldTrigger'],
    { text: 'Tamaseed and shield trigger are modeled; graveyard and evolution abilities are not.' }
  ),
  meta_genesis_leviya: profile(
    'meta_genesis_leviya',
    'Leviya no Jiban',
    ['nature'],
    'tamaseed',
    5,
    0,
    'Red Command Dragon/Snow Fairy/Lasters',
    ['shieldTrigger'],
    { text: 'Tamaseed and shield trigger are modeled; mana-zone summon is not.' }
  ),
  meta_genesis_eringi: profile(
    'meta_genesis_eringi',
    'Uchu Yosei Eringi',
    ['light', 'water', 'nature'],
    'creature',
    5,
    4500,
    'Snow Fairy',
    ['blocker', 'shieldTrigger'],
    { text: 'Blocker and shield-trigger-plus abilities are not fully simulated.' }
  ),
  meta_genesis_scorpion: profile(
    'meta_genesis_scorpion',
    'Gokai! Grand Slam Scorpion',
    ['nature'],
    'tamaseed',
    5,
    14000,
    'Giant Insect/ACE',
    [],
    {
      effect: { type: 'untapMana', count: 4 },
      text: 'Simulator untaps up to four mana cards on entry; creature-mode condition, T-breaker, and attack loop are not.'
    }
  ),
  meta_genesis_manhattan: profile(
    'meta_genesis_manhattan',
    'Manhattan no Kokoroe',
    ['nature'],
    'tamaseed',
    6,
    0,
    'Jokers/Lasters',
    [],
    { text: 'Tamaseed is modeled; its board reset and summon restriction are not.' }
  ),
  meta_genesis_souzamaru: profile(
    'meta_genesis_souzamaru',
    'Kirifuda Konsei Koju Aogirimaru',
    ['light', 'water'],
    'creature',
    6,
    6000,
    'Dispecter/Poseidia Dragon/Guardian/Shinobi',
    ['blocker', 'doubleBreaker'],
    { text: 'Ninja Strike, EX Life, and attack prevention are not simulated.' }
  ),
  meta_genesis_arcadia_spark: profile(
    'meta_genesis_arcadia_spark',
    'Arcadia Spark',
    ['light', 'water'],
    'spell',
    8,
    0,
    '',
    ['shieldTrigger'],
    { text: 'Its removal modes are not simulated.' }
  ),
  meta_genesis_dogiragon_reverse: profile(
    'meta_genesis_dogiragon_reverse',
    'Hageshiki Kirifuda Dogiragon Reverse',
    ['light', 'nature'],
    'creature',
    8,
    15000,
    'Exdreamer/Mega Command Dragon/Revolution Army/Hamukatsu Corps',
    ['blocker', 'tripleBreaker'],
    { text: 'Revolution Change and end-turn summons are not simulated.' }
  )
};
