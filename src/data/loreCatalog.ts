export interface LoreEntry {
  id: string;
  title: string;
  category: 'quest' | 'biome' | 'relic' | 'creature' | 'portal';
  biome: string;
  difficulty: string;
  summary: string;
  worldPrompt: string;
  rewardShards: number;
}

export const LORE_CATALOG: LoreEntry[] = [
  {
    id: 'quest_citadel_shards',
    title: 'Світанок Цитаделі Етерії',
    category: 'quest',
    biome: 'Сонячна Цитадель',
    difficulty: 'Початковий · 12 уламків',
    summary:
      'Зберіть стародавні ефірні уламки навколо Обеліску Порталу, перемагаючи Тіньових Вартових, щоб пробудити Древній Маяк.',
    worldPrompt:
      'First-person continuous forward walk across an ancient sunlit stone citadel courtyard with glowing cyan obelisks, mossy marble pillars, fluttering banners, and gentle footsteps on flagstones.',
    rewardShards: 120,
  },
  {
    id: 'portal_crystal_caverns',
    title: 'Кришталеві Печери Валдура',
    category: 'portal',
    biome: 'Підземний Розлом',
    difficulty: 'Середній · Портал Genie 4',
    summary:
      'Таємний портал крізь базальтову арку веде у біолюмінесцентні гроти, де ростуть сапфірові кристали та течуть срібні струмки.',
    worldPrompt:
      'First-person steady movement gliding along a narrow crystal cavern walkway illuminated by glowing turquoise stalagmites, dripping water echoes, and crystalline chimes on stone.',
    rewardShards: 200,
  },
  {
    id: 'portal_obsidian_forge',
    title: 'Обсидіанова Кузня Титанів',
    category: 'portal',
    biome: 'Вулканічний Хребет',
    difficulty: 'Високий · Портал Genie 4',
    summary:
      'Розкинута над розпеченими потоками лави стародавня кузня, де зберігаються рецепти вогняних рун та загартованої сталі.',
    worldPrompt:
      'First-person continuous walk across a basalt bridge inside a volcanic obsidian forge with glowing molten rivers below, rising embers, heavy iron chains, and crackling heat.',
    rewardShards: 260,
  },
  {
    id: 'portal_whispering_grove',
    title: 'Шепочучий Ліс Смарагдових Духів',
    category: 'portal',
    biome: 'Древня Пуща',
    difficulty: 'Спокійний · Портал Genie 4',
    summary:
      'Могутні тисові дерева переплітаються над камʼяною стежкою, а в повітрі кружляють золоті світлячки і пилок древніх рун.',
    worldPrompt:
      'First-person gentle walk along a winding moss-covered stone forest trail beneath towering ancient oaks, golden sunbeams piercing emerald canopy mist, rustling leaves and soft crunch of soil.',
    rewardShards: 180,
  },
  {
    id: 'creature_shadow_construct',
    title: 'Тіньовий Конструкт Валдура',
    category: 'creature',
    biome: 'Сонячна Цитадель',
    difficulty: 'Ворог · Ближній бій',
    summary:
      'Оживлений рунами темного обсидіану страж. Перед потужним випадом заряджає червоне ядро на 0.5 секунди — ухиляйтеся ривком (Space).',
    worldPrompt:
      'First-person exploration inside a ruined gothic stone sanctuary with floating dark obsidian monoliths, wind whistling through arches, and gravel footsteps.',
    rewardShards: 90,
  },
  {
    id: 'creature_ember_wisp',
    title: 'Іскровий Слідопит (Дальній бій)',
    category: 'creature',
    biome: 'Зовнішні Руїни',
    difficulty: 'Ворог · Магічні снаряди',
    summary:
      'Швидкий літаючий дух, що тримає дистанцію та випускає світлові сфери після прицільного спалаху. Знищуйте швидкою контратакою.',
    worldPrompt:
      'First-person swift glide across moonlit ancient ruins surrounded by floating luminous fireflies, crumbling marble colonnades, and distant owl calls.',
    rewardShards: 110,
  },
  {
    id: 'creature_iron_bastion',
    title: 'Залізний Бастіон-Голем',
    category: 'creature',
    biome: 'Зовнішній Бастіон',
    difficulty: 'Елітний ворог · Танк',
    summary:
      'Важкоброньований вартовій, що здійснює лінійний таран після гучного замаху. Забирає найбільше здоровʼя при прямому зіткненні.',
    worldPrompt:
      'First-person march through a massive medieval fortress courtyard with stone battlements, heavy wooden gates, and echoing boots on wet cobblestones.',
    rewardShards: 150,
  },
  {
    id: 'relic_aether_astrolabe',
    title: 'Астролябія Міжсвіття',
    category: 'relic',
    biome: 'Обсерваторія Порталів',
    difficulty: 'Реліквія · Артефакт',
    summary:
      'Латунно-кришталевий прилад, який синхронізує Telegram-портал гравця з реальним часом живих світів Genie 4.',
    worldPrompt:
      'First-person walk into a grand celestial observatory with rotating brass astrolabe rings, open starry night dome, and crisp footsteps on polished slate.',
    rewardShards: 220,
  },
  {
    id: 'quest_telegram_envoy',
    title: 'Посланець Гільдії Telegram',
    category: 'quest',
    biome: 'Торгова Площа',
    difficulty: 'Кооперативний · Крос-платформний',
    summary:
      'Синхронізуйте свій профіль між Telegram Mini App та веб-браузером, щоб переносити уламки ефіру та рекорди в реальному часі.',
    worldPrompt:
      'First-person walk through a bustling lantern-lit fantasy guild courtyard with wooden market stalls, carved stone fountain, and warm evening breeze.',
    rewardShards: 140,
  },
  {
    id: 'biome_sky_archipelago',
    title: 'Небесний Архіпелаг Ефіру',
    category: 'biome',
    biome: 'Хмарні Острови',
    difficulty: 'Високий · Дослідження',
    summary:
      'Ширяючі над морем туману острови, зʼєднані підвісними мостами та рунічними потоками вітру.',
    worldPrompt:
      'First-person walk across a wooden suspension bridge spanning floating sunlit sky islands above white clouds, wind rushing through flags and creaking ropes.',
    rewardShards: 240,
  },
];
