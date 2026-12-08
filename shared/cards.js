/**
 * Shared Card Database & Starter Decks for Duel Master / Kaijudo 3D
 * Contains all 2,636 cards imported from https://db.duelmasters.us/search
 */
import allCards from './allCards.json' with { type: 'json' };

export const CIVILIZATIONS = {
  fire: {
    id: 'fire',
    name: 'Fire',
    color: '#ef4444',
    accent: '#fb923c',
    dark: '#7f1d1d',
    glow: 0xff4500,
    symbol: '🔥'
  },
  water: {
    id: 'water',
    name: 'Water',
    color: '#3b82f6',
    accent: '#38bdf8',
    dark: '#1e3a8a',
    glow: 0x00bfff,
    symbol: '💧'
  },
  nature: {
    id: 'nature',
    name: 'Nature',
    color: '#22c55e',
    accent: '#a3e635',
    dark: '#14532d',
    glow: 0x22c55e,
    symbol: '🌿'
  },
  light: {
    id: 'light',
    name: 'Light',
    color: '#eab308',
    accent: '#fef08a',
    dark: '#713f12',
    glow: 0xfacc15,
    symbol: '☀️'
  },
  darkness: {
    id: 'darkness',
    name: 'Darkness',
    color: '#a855f7',
    accent: '#c084fc',
    dark: '#3b0764',
    glow: 0x9333ea,
    symbol: '💀'
  }
};

export const CARDS = allCards;

// Build a curated 40-card Classic Set (DM-01..DM-06) showcase deck from the imported database
const classicShowcaseIds = Object.values(allCards)
  .filter((c) => c.type === 'creature' && c.cost >= 2 && c.cost <= 6 && ['DM-01', 'DM-02', 'DM-03', 'DM-04'].includes(c.set))
  .slice(0, 40)
  .map((c) => c.id);

export const DECK_PRESETS = {
  fire_darkness: {
    id: 'fire_darkness',
    name: 'Blazing Shadow (Fire / Darkness)',
    description: 'Aggressive Speed Attackers combined with Slayer & Destruction spells.',
    cards: [
      'immortal_baron', 'immortal_baron', 'immortal_baron', 'immortal_baron',
      'brawler_zyler', 'brawler_zyler', 'brawler_zyler',
      'pyro_striker', 'pyro_striker', 'pyro_striker', 'pyro_striker',
      'bolshack_sentinel', 'bolshack_sentinel', 'bolshack_sentinel',
      'crimson_wyvern', 'crimson_wyvern',
      'crimson_hammer', 'crimson_hammer', 'crimson_hammer',
      'tornado_flame', 'tornado_flame', 'tornado_flame',
      'bloody_squito', 'bloody_squito', 'bloody_squito',
      'gregorian_worm', 'gregorian_worm', 'gregorian_worm',
      'bone_assassin', 'bone_assassin', 'bone_assassin',
      'death_smoke', 'death_smoke', 'death_smoke',
      'terror_pit', 'terror_pit', 'terror_pit', 'terror_pit',
      'deathliger', 'vampire_silphy'
    ]
  },
  water_light: {
    id: 'water_light',
    name: 'Tidal Radiance (Water / Light)',
    description: 'Defensive Blockers, card draw, bounce tempo, and Holy Awe.',
    cards: [
      'la_ura_giga', 'la_ura_giga', 'la_ura_giga', 'la_ura_giga',
      'aqua_guard', 'aqua_guard', 'aqua_guard', 'aqua_guard',
      'emerald_mist', 'emerald_mist', 'emerald_mist',
      'aqua_hulcus', 'aqua_hulcus', 'aqua_hulcus', 'aqua_hulcus',
      'dia_nork', 'dia_nork', 'dia_nork',
      'corile_strategist', 'corile_strategist', 'corile_strategist',
      'crystal_paladin', 'crystal_paladin',
      'aqua_surfer', 'aqua_surfer', 'aqua_surfer',
      'gran_gure', 'gran_gure',
      'hanusa_radiance', 'hanusa_radiance',
      'spiral_gate', 'spiral_gate', 'spiral_gate',
      'cyber_brain', 'cyber_brain',
      'solar_ray', 'solar_ray',
      'holy_awe', 'holy_awe', 'holy_awe'
    ]
  },
  nature_fire: {
    id: 'nature_fire',
    name: 'Wild Inferno (Nature / Fire)',
    description: 'Fast mana ramp into massive Double Breakers and Power Attackers.',
    cards: [
      'roaming_bristle', 'roaming_bristle', 'roaming_bristle',
      'faerie_life', 'faerie_life', 'faerie_life', 'faerie_life',
      'bronze_arm_tribe', 'bronze_arm_tribe', 'bronze_arm_tribe', 'bronze_arm_tribe',
      'mighty_shouter', 'mighty_shouter', 'mighty_shouter', 'mighty_shouter',
      'barkwhip_smasher', 'barkwhip_smasher', 'barkwhip_smasher',
      'deathblade_beetle', 'deathblade_beetle', 'deathblade_beetle',
      'natural_snare', 'natural_snare', 'natural_snare',
      'brawler_zyler', 'brawler_zyler', 'brawler_zyler',
      'pyro_striker', 'pyro_striker', 'pyro_striker',
      'bolshack_sentinel', 'bolshack_sentinel', 'bolshack_sentinel',
      'crimson_wyvern', 'crimson_wyvern', 'crimson_wyvern',
      'crimson_hammer', 'crimson_hammer',
      'tornado_flame', 'tornado_flame'
    ]
  },
  classic_all_stars: {
    id: 'classic_all_stars',
    name: 'DM Classic Showcase (2,636 Card DB)',
    description: '40-card showcase featuring classic DM-01 to DM-04 creatures from the full database.',
    cards: classicShowcaseIds
  }
};
