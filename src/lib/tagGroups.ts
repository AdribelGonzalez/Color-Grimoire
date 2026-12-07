// Broad moods vs. specific details. A page tagged "sunflower" is also a "flowers" page, so a
// broad search ("in the mood for flowers") finds it. Pure data + functions, no loading.
import { cleanTag, tagKey } from './tagMatch';

/** broad tag → the specific tags that also mean it */
export const GROUPS: Record<string, string[]> = {
  flowers: ['flower', 'sunflower', 'tulip', 'tulips', 'rose', 'roses', 'daisy', 'clover', 'blossom', 'cherry blossom', 'bouquet', 'flower shop', 'florist',
    'flower crown', 'lily', 'lavender', 'hydrangea', 'poppy', 'garden gate', 'flower stall'],
  plants: ['plant', 'cactus', 'herbs', 'greenhouse', 'carnivorous plant', 'seaweed', 'garden shed', 'watering can', 'gardening', 'garden', 'leaves', 'leaf',
    'vines', 'ivy', 'prickly pear', 'potted plant', 'succulent'],
  nature: ['forest', 'tree', 'trees', 'willow tree', 'mountains', 'hills', 'river', 'lake', 'pond', 'waterfall', 'cave', 'desert', 'swamp', 'park', 'trail',
    'hiking', 'camping', 'campsite', 'mushroom', 'mushrooms', 'pinecone', 'meadow', 'woods'],
  water: ['pond', 'lake', 'river', 'ocean', 'sea', 'beach', 'waterfall', 'underwater', 'rain', 'swimming', 'pool', 'swimming pool', 'kiddie pool', 'hot tub',
    'hot spring', 'fishing', 'boat', 'rowboat', 'canoe', 'kayak', 'dock', 'surfing', 'water park', 'fountain', 'paper boat', 'puddle'],
  sky: ['moon', 'stars', 'star', 'clouds', 'cloud', 'sun', 'sunset', 'sunrise', 'rainbow', 'shooting star', 'stargazing', 'night sky', 'celestial', 'planet',
    'space', 'kite', 'airplane', 'hot air balloon'],
  animals: ['cat', 'dog', 'bunny', 'bear', 'fox', 'frog', 'cow', 'pig', 'horse', 'horses', 'goat', 'sheep', 'alpaca', 'mouse', 'rat', 'raccoon', 'squirrel',
    'deer', 'reindeer', 'panda', 'koala', 'elephant', 'monkey', 'leopard', 'tiger', 'lion', 'wolf', 'capybara', 'hedgehog', 'otter', 'hamster', 'puppy',
    'kitten', 'teddy bear', 'snake', 'turtle', 'snail', 'bat', 'armadillo', 'coyote', 'longhorn', 'bull', 'cows', 'unicorn', 'dragon', 'dinosaur', 'hippo'],
  birds: ['bird', 'duck', 'ducks', 'ducklings', 'chick', 'chicken', 'chickens', 'hen', 'owl', 'raven', 'crow', 'penguin', 'goose', 'pelican', 'swan',
    'parrot', 'toucan', 'flamingo'],
  bugs: ['bug', 'bee', 'bees', 'butterfly', 'ladybug', 'spider', 'moth', 'beetle', 'caterpillar', 'firefly', 'dragonfly', 'ant'],
  'sea life': ['fish', 'whale', 'dolphin', 'jellyfish', 'crab', 'octopus', 'seashell', 'shell', 'shells', 'starfish', 'mermaid', 'aquarium', 'fish tank',
    'fishbowl', 'coral'],
  food: ['cake', 'cookies', 'cookie', 'pie', 'apple pie', 'bread', 'pizza', 'candy', 'sweets', 'ice cream', 'popsicle', 'fruit', 'vegetables', 'strawberry',
    'strawberries', 'cherries', 'cherry', 'apple', 'grapes', 'berries', 'blueberries', 'watermelon', 'lemon', 'pears', 'carrot', 'corn', 'snacks',
    'snack', 'cupcake', 'cupcakes', 'honey', 'cheese', 'jam', 'breakfast', 'lunch', 'dinner', 'picnic', 'popcorn', 'desserts', 'donut', 'donuts', 'tacos',
    'sushi', 'baking', 'cooking', 'bakery', 'pastry', 'croissant', 'pancakes', 'bbq', 'soup', 'candy cane', 'gingerbread', 'marshmallows', 'lollipop', 'toast'],
  drinks: ['tea', 'coffee', 'hot cocoa', 'juice', 'lemonade', 'soda', 'milk', 'bubble tea', 'sweet tea', 'cafe', 'tea party', 'teapot', 'teacup', 'smoothie'],
  shop: ['bakery', 'cafe', 'candy shop', 'flower shop', 'bookshop', 'bookstore', 'book shop', 'toy shop', 'grocery store', 'market', 'fruit stand',
    'juice stand', 'juice shop', 'taco stand', 'cheese shop', 'music shop', 'restaurant', 'boutique', 'shopping', 'vegetable stand', 'ice cream shop',
    'christmas market', 'garage sale', 'clothing store', 'thrift store', 'coffee shop', 'lemonade stand', 'post office', 'hair salon', 'flea market'],
  home: ['kitchen', 'bedroom', 'bathroom', 'living room', 'laundry', 'attic', 'closet', 'garage', 'nursery', 'pantry', 'dressing room', 'fireplace', 'sofa',
    'armchair', 'bed', 'bathtub', 'bath', 'desk', 'office', 'sewing room', 'cat room', 'reading nook', 'porch', 'patio', 'balcony', 'house', 'cabin',
    'cleaning', 'treehouse'],
  crafts: ['painting', 'drawing', 'sewing', 'knitting', 'yarn', 'quilting', 'pottery', 'crafts', 'art', 'art studio', 'art room', 'art desk', 'easel',
    'stationery', 'sewing machine', 'crochet', 'embroidery', 'scrapbook', 'writing'],
  music: ['guitar', 'piano', 'violin', 'drum', 'drums', 'concert', 'records', 'record player', 'band', 'cello', 'harp', 'flute', 'banjo', 'jukebox',
    'gramophone', 'music shop', 'singing', 'caroling', 'headphones'],
  books: ['reading', 'library', 'bookshop', 'bookstore', 'book shop', 'reading nook', 'studying', 'study'],
  christmas: ['santa', 'christmas tree', 'candy cane', 'stockings', 'stocking', 'mistletoe', 'nutcracker', 'grinch', "santa's workshop", 'christmas market',
    'santa hat', 'santa sack', 'mrs claus', 'letter to santa', 'cookies for santa', 'ornaments', 'gingerbread house', 'sleigh'],
  halloween: ['trick or treat', 'jack o lantern', 'costumes'],
  easter: ['easter eggs', 'easter bunny'],
  valentines: [],
  holiday: ['christmas', 'halloween', 'easter', 'valentines', 'thanksgiving', 'new year', 'birthday'],
  winter: ['snow', 'snowman', 'sledding', 'sled', 'ice skating', 'snow globe', 'christmas', 'ice fishing', 'skiing', 'igloo'],
  autumn: ['pumpkin patch', 'scarecrow', 'raking', 'fall leaves', 'apple picking', 'thanksgiving'],
  summer: ['beach', 'sandcastle', 'sand castle', 'kiddie pool', 'surfing', 'popsicle', 'watermelon', 'beach ball', 'beach umbrella', 'water park',
    'slip n slide', 'palm tree', 'swimming'],
  spring: ['tulip', 'tulips', 'easter', 'blossom', 'cherry blossom'],
  love: ['hearts', 'heart', 'valentines', 'heart balloon', 'heart box', 'hug', 'hugging', 'date', 'wedding', 'bff', 'friendship'],
  spooky: ['ghost', 'skull', 'skeleton', 'gravestone', 'bat', 'reaper', 'mummy', 'zombie', 'vampire', 'coffin', 'haunted house', 'monster', 'spider web',
    'plague doctor', 'frankenstein', 'cthulhu', 'bones', 'halloween', 'graveyard'],
  witchy: ['witch', 'witch hat', 'cauldron', 'potion', 'broom', 'crystal ball', 'crystal', 'crystals', 'pentagram', 'ouija', 'wand', 'witch kitchen',
    'spell book', 'tarot', 'black cat'],
  magical: ['fairy', 'unicorn', 'dragon', 'wand', 'portal', 'floating islands', 'mermaid', 'elf', 'gnome', 'magic'],
  people: ['girl', 'boy', 'woman', 'man', 'kid', 'baby', 'witch', 'cowboy', 'cowgirl', 'santa', 'chef', 'nurse'],
  travel: ['suitcase', 'packing', 'airplane', 'train', 'camper', 'tour bus', 'road trip', 'car ride', 'bus stop', 'travel'],
  western: ['cowboy', 'cowgirl', 'rodeo', 'lasso', 'cowboy boots', 'longhorn', 'mechanical bull'],
  farm: ['barn', 'tractor', 'hay', 'hay bales', 'henhouse', 'chicken coop', 'pumpkin patch', 'scarecrow', 'honey farm', 'stable'],
};

/** Broad moods that have no specifics underneath but still belong with the moods. */
const MOOD_ONLY = ['indoors', 'outdoors', 'underwater', 'night', 'window', 'cozy', 'cute', 'whimsical', 'rainy'];

const parents = new Map<string, string[]>();
for (const [broad, list] of Object.entries(GROUPS))
  for (const t of list) { const k = tagKey(t); parents.set(k, [...(parents.get(k) ?? []), broad]); }
const MOODS = new Set([...Object.keys(GROUPS), ...MOOD_ONLY].map(tagKey));

/** Is this a broad mood tag (shown apart from the specific ones)? */
export const isMood = (tag: string) => MOODS.has(tagKey(tag));

/** The tags plus every broad tag they imply (sunflower → flowers; santa → christmas → holiday, winter). */
export function broaden(tags: string[]): string[] {
  const out = tags.map(cleanTag).filter(Boolean);
  const seen = new Set(out.map(tagKey));
  for (let i = 0; i < out.length; i++)
    for (const p of parents.get(tagKey(out[i])) ?? [])
      if (!seen.has(tagKey(p))) { seen.add(tagKey(p)); out.push(p); }
  return out;
}
