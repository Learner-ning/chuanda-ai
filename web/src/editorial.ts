import type { Look } from './api';

export const scenes = ['日常', '通勤', '约会', '旅行'] as const;
export type Editorial = Look & { note: string; palette: string[]; credit: string };

function look(key: string, title: string, scene: typeof scenes[number], tags: string[], palette: string[], note: string, source: string): Editorial {
  const credit = source.includes('-') ? `https://images.unsplash.com/photo-${source}?w=1080` : `https://www.pexels.com/photo/${source}/`;
  return { id: `edit-${key}`, imageUrl: new URL(`../assets/${key}.webp`, import.meta.url).href, title, scene, tags, palette, note, credit };
}

const rose = look('rose', '粉调漫游', '约会', ['粉色外套', '小黑裙', '短靴'], ['#eeb1ab','#22201f','#e7d2df'], '让短裙的下摆比外套短一点，露出一截浅粉色长袜。手里的小黑包和脚上的短靴刚好呼应。', '2043590');
const walk = look('tweed', '街角的拿铁', '通勤', ['驼色大衣', '针织', '礼帽'], ['#c39e80','#f8f2e6','#392924'], '驼色大衣里搭一件米白针织衫，把上衣下摆收进腰间。最后戴一顶深一色的帽子，把视线往上带。', '3317434');
const linen = look('swell', '亚麻慢调', '日常', ['条纹衬衫', '亚麻', '阔腿裤'], ['#dcc6b2','#9e6552','#829398'], '把宽松衬衫塞进高腰阔腿裤，袖子随手挽到手肘。暖棕和浅蓝放在一起，条纹也变得柔和。', '5886044');

export const editorials = [
  walk,
  look('brick', '深绿格纹与酒红', '日常', ['格纹', '大衣', '手袋'], ['#1d3738','#1b2028','#803741'], '深色格纹外套配一只酒红手袋，两种颜色都压低明度。把最亮的细节留给包口的一排金属铆钉。', '1485968579580-b6d095142e6e'),
  look('caramel', '琥珀色午后', '约会', ['衬衫', '缎面', '墨镜'], ['#ddc8b3','#a36438','#d78430'], '用衬衫下摆打个结，给宽松的轮廓收一道腰线。琥珀色镜片和棕色下装，让上下两种材质有了联系。', '1926769'),
  look('coast', '海风与雾蓝', '旅行', ['连衣裙', '蓝色', '海边'], ['#a3c2d6','#f5eee2','#709699'], '海边适合会随风飘动的裙摆。用同色腰带轻轻系住长裙，留出肩颈线条，配饰越少越好。', '1539008835657-9e8e9680c956'),
  look('denim', '红鞋配蓝牛仔', '日常', ['条纹', '牛仔', '平底鞋'], ['#f7f6ee','#8396a7','#9a2223'], '白衬衫、蓝牛仔，再加一双红鞋。把红白条纹叠穿在衬衫里面，只露出一点领口和袖边。', '1525507119028-ed4c629a60a3'),
  rose,
  look('plaid', '系带大衣的线条', '通勤', ['大衣', '驼色', '高领'], ['#bf905f','#25211f','#a8a29d'], '内搭和长裤都选黑色，让敞开的领口形成一个窄 V。腰带系在略高于自然腰线的位置，留一端垂下。', '1539533018447-63fcce2678e3'),
  look('white', '白色阶梯', '旅行', ['露肩', '白色', '短裙'], ['#f6f4ed','#b7d0dd','#47453e'], '露肩上衣搭同色短裙，荷叶边给纯白造型多添一层阴影。换上轻便的平底鞋，就能沿着小巷慢慢走。', '1515372039744-b8f02a3ae446'),
  linen,
  look('red', '一抹勃艮第红', '通勤', ['酒红', '高领', '墨镜'], ['#531927','#dfc4be','#242126'], '深酒红外套配浅粉高领，两个相近色靠明暗拉开距离。用深色墨镜和利落的下装收尾。', '291762'),
  look('jeans', '牛仔里的连帽衫', '旅行', ['牛仔', '卫衣', '叠穿'], ['#739bb3','#adb0b5','#313333'], '牛仔外套选宽松一号，容得下里面的连帽衫。把帽子翻出来，露出一圈灰色，再加一顶针织帽。', '1517841905240-472988babdf9'),
  { id: 'edit-check', title: '复古格纹与长靴', scene: '约会', tags: ['格纹', '西装', '长靴'], palette: ['#aa7b5a','#f3e7d6','#282320'], note: '用一件稍长的格纹西装配黑色长靴。翻出白衬衫领口和袖口，给深棕色添两处亮色。', imageUrl: new URL('../assets/editorial-portrait.jpg', import.meta.url).href, credit: 'https://www.pexels.com/photo/28302556/' },
] satisfies Editorial[];

export const features = [
  { look: rose, detail: new URL('../assets/cafe.webp', import.meta.url).href, caption: 'Pink hour', line: '粉色大衣与小黑裙的街角约会', theme: 'rose' },
  { look: walk, detail: new URL('../assets/plaid.webp', import.meta.url).href, caption: 'Café walk', line: '用深浅不一的驼色搭出层次', theme: 'latte' },
  { look: linen, detail: new URL('../assets/stripe.webp', import.meta.url).href, caption: 'Slow days', line: '宽松衬衫，让周末的节奏慢下来', theme: 'linen' },
];
