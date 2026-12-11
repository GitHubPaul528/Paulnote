import {
  Apple, Aperture, Archive, Baby, Bike, Book, BookMarked, BookOpen, Bookmark, Brain, Briefcase, Brush, Bug,
  Building2, Cake, Calculator, Calendar, Camera, Car, Cat, Check, ChefHat, Clapperboard, ClipboardList, Clock,
  CodeXml, Coffee, Compass, Cpu, Database, Dog, Drama, Dumbbell, Feather, FileText, Files, Film, Flag, Flower2,
  Folder, Footprints, Frame, Gift, GitBranch, Glasses, Globe, GraduationCap, Guitar, Headphones, Heart, Highlighter,
  House, IceCreamCone, Image, Kanban, Lamp, Languages, Leaf, Library, Lightbulb, ListTodo, Luggage, Mail, Map as MapIcon,
  MapPin, Mic, Moon, Mountain, Music, Music2, Navigation, Newspaper, Notebook, NotebookPen, Palette, PawPrint, Pen,
  PenLine, Pencil, Phone, Pizza, Plane, Podcast, Presentation, Quote, Radio, Rocket, School, ScrollText, Settings,
  Shapes, Ship, Shirt, ShoppingBag, Sparkles, Speaker, Star, Sun, Target, Tent, Terminal, TrainFront, Trees, Trophy,
  Tv, Umbrella, Users, Utensils, UtensilsCrossed, WandSparkles, Wine, Wrench, type LucideIcon,
} from 'lucide-react';

/** Stored board icons: 14 legacy names, `lucide:<kebab>`, `emoji:<grapheme>`, `text:<1-2 chars>`, `asset:<assetId>`. */
export const BOARD_ICON_CATEGORIES = ['推荐', '知识写作', '影音艺术', '旅行运动', '生活饮食', '工作开发'] as const;
export type BoardIconCategory = typeof BOARD_ICON_CATEGORIES[number];

export const LEGACY_BOARD_ICON_NAMES = [
  'folder', 'book', 'music', 'chef', 'pen', 'palette', 'train', 'tv', 'brain', 'footprints', 'compass', 'code', 'building', 'star',
] as const;
export type LegacyBoardIconName = typeof LEGACY_BOARD_ICON_NAMES[number];

export const BOARD_ICON_COLOR_PRESETS = ['slate', 'teal', 'sage', 'rose', 'mauve', 'plum', 'blue', 'amber'] as const;
export type BoardIconColorPreset = typeof BOARD_ICON_COLOR_PRESETS[number];

export const BOARD_ICON_COLOR_LABELS: Record<BoardIconColorPreset, string> = {
  slate: '石板', teal: '青绿', sage: '鼠尾草', rose: '玫瑰', mauve: '藕荷', plum: '梅子', blue: '蓝', amber: '琥珀',
};

export interface BoardIconEntry {
  name: string;
  label: string;
  categories: readonly BoardIconCategory[];
  keywords: readonly string[];
  legacy?: LegacyBoardIconName;
  Icon: LucideIcon;
}

export type ResolvedBoardIcon =
  | { kind: 'lucide'; name: string; label: string; Icon: LucideIcon }
  | { kind: 'emoji'; value: string }
  | { kind: 'text'; value: string }
  | { kind: 'asset'; assetId: string };

export interface EmojiPreset {
  value: string;
  label: string;
  keywords: readonly string[];
}

const recommend = '推荐';
const writing = '知识写作';
const media = '影音艺术';
const travel = '旅行运动';
const life = '生活饮食';
const work = '工作开发';

function kebab(displayName: string): string {
  return displayName
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/([A-Za-z])(\d)/g, '$1-$2')
    .toLowerCase();
}

function entry(
  Icon: LucideIcon,
  label: string,
  categories: readonly BoardIconCategory[],
  keywords: readonly string[],
  legacy?: LegacyBoardIconName,
): BoardIconEntry {
  const displayName = Icon.displayName;
  if (!displayName) throw new Error('Board icon is missing a Lucide name');
  return { name: kebab(displayName), label, categories, keywords, legacy, Icon };
}

export const BOARD_ICONS: readonly BoardIconEntry[] = [
  entry(Folder, '文件夹', [recommend, work], ['文件', '目录', 'files'], 'folder'),
  entry(BookOpen, '书', [recommend, writing], ['阅读', '书籍', '知识', 'read', 'study'], 'book'),
  entry(Music, '音乐', [recommend, media], ['歌曲', '旋律', 'song', 'audio'], 'music'),
  entry(ChefHat, '烹饪', [recommend, life], ['厨师', '做饭', '美食', 'cook', 'food'], 'chef'),
  entry(Pen, '笔', [recommend, writing], ['书写', '写作', 'write'], 'pen'),
  entry(Palette, '调色板', [recommend, media], ['颜色', '绘画', '艺术', 'color', 'art'], 'palette'),
  entry(TrainFront, '列车', [recommend, travel], ['火车', '铁路', '旅行', 'travel'], 'train'),
  entry(Tv, '电视', [recommend, media], ['影视', '屏幕', 'video', 'screen'], 'tv'),
  entry(Brain, '思维', [recommend, writing], ['大脑', '想法', '思考', 'idea', 'think'], 'brain'),
  entry(Footprints, '足迹', [recommend, travel], ['脚步', '行走', 'walk', 'steps'], 'footprints'),
  entry(Compass, '指南针', [recommend, travel], ['方向', '导航', '探索', 'direction'], 'compass'),
  entry(CodeXml, '代码', [recommend, work], ['编程', '开发', 'dev', 'programming'], 'code'),
  entry(Building2, '建筑', [recommend, work], ['公司', '办公楼', 'office', 'company'], 'building'),
  entry(Star, '星标', [recommend, work], ['收藏', '重要', 'favorite'], 'star'),
  entry(Lightbulb, '灵感', [recommend, writing], ['点子', '灯泡', 'idea']),
  entry(Heart, '心', [recommend, life], ['喜欢', '爱', 'love']),
  entry(Camera, '相机', [recommend, media], ['拍照', '摄影', 'photo']),
  entry(Coffee, '咖啡', [recommend, life], ['饮品', 'cafe']),
  entry(Bookmark, '书签', [recommend, writing], ['标记', '收藏', 'mark']),
  entry(Plane, '飞机', [recommend, travel], ['航班', '飞行', 'flight', 'travel']),
  entry(Calendar, '日历', [recommend, work], ['日期', '日程', 'date', 'schedule']),
  entry(Rocket, '火箭', [recommend, work], ['启动', '发布', 'launch']),
  entry(Book, '书籍', [writing], ['合订本', 'closed']),
  entry(Library, '图书馆', [writing], ['藏书', 'library']),
  entry(Notebook, '笔记本', [writing], ['笔记', 'notes']),
  entry(NotebookPen, '手账', [writing], ['日记', 'journal']),
  entry(PenLine, '划线笔', [writing], ['批注', 'annotate']),
  entry(Pencil, '铅笔', [writing], ['草稿', 'draft']),
  entry(Feather, '羽毛笔', [writing], ['文学', 'quill']),
  entry(ScrollText, '卷轴', [writing], ['文献', '古文', 'scroll']),
  entry(FileText, '文档', [writing], ['文稿', 'document']),
  entry(Files, '文件堆', [writing], ['资料', 'documents']),
  entry(Newspaper, '报纸', [writing], ['新闻', 'news']),
  entry(GraduationCap, '学士帽', [writing], ['毕业', '学习', 'education']),
  entry(School, '学校', [writing], ['课堂', 'campus']),
  entry(Quote, '引用', [writing], ['语录', 'citation']),
  entry(Languages, '语言', [writing], ['翻译', 'translate']),
  entry(Highlighter, '荧光笔', [writing], ['高亮', '标记', 'highlight']),
  entry(Archive, '档案', [writing], ['归档', '存档']),
  entry(BookMarked, '藏书', [writing], ['书签本', 'marked']),
  entry(Glasses, '眼镜', [writing], ['阅读', 'reading']),
  entry(Lamp, '台灯', [writing], ['阅读灯', 'desk']),
  entry(Music2, '音符', [media], ['乐谱', 'note']),
  entry(Headphones, '耳机', [media], ['聆听', 'audio']),
  entry(Mic, '麦克风', [media], ['录音', 'podcast']),
  entry(Radio, '电台', [media], ['广播', 'radio']),
  entry(Clapperboard, '场记板', [media], ['电影', 'movie']),
  entry(Film, '胶片', [media], ['影片', 'cinema']),
  entry(Image, '图片', [media], ['图像', 'photo']),
  entry(Brush, '画笔', [media], ['绘画', 'paint']),
  entry(Drama, '戏剧', [media], ['面具', 'theater']),
  entry(Guitar, '吉他', [media], ['乐器', 'instrument']),
  entry(Speaker, '扬声器', [media], ['声音', 'sound']),
  entry(Podcast, '播客', [media], ['节目', 'audio']),
  entry(Aperture, '光圈', [media], ['镜头', 'lens']),
  entry(WandSparkles, '魔棒', [media], ['魔法', 'magic']),
  entry(Shapes, '形状', [media], ['几何', 'geometry']),
  entry(Frame, '画框', [media], ['边框', 'picture']),
  entry(MapIcon, '地图', [travel], ['路线', 'map']),
  entry(MapPin, '地点', [travel], ['位置', 'pin', 'location']),
  entry(Car, '汽车', [travel], ['驾车', 'drive']),
  entry(Ship, '轮船', [travel], ['航海', 'boat']),
  entry(Bike, '自行车', [travel], ['骑行', 'cycling']),
  entry(Mountain, '山', [travel], ['徒步', 'hiking']),
  entry(Tent, '帐篷', [travel], ['露营', 'camp']),
  entry(Luggage, '行李', [travel], ['旅行箱', 'suitcase']),
  entry(Globe, '地球', [travel], ['世界', 'world']),
  entry(Sun, '太阳', [travel], ['晴天', 'weather']),
  entry(Umbrella, '雨伞', [travel], ['下雨', 'rain']),
  entry(Trophy, '奖杯', [travel], ['胜利', 'award']),
  entry(Dumbbell, '哑铃', [travel], ['健身', 'gym']),
  entry(Flag, '旗帜', [travel], ['标记', 'flag']),
  entry(Navigation, '导航', [travel], ['方向', 'gps']),
  entry(Trees, '树林', [travel], ['森林', 'forest']),
  entry(Utensils, '餐具', [life], ['吃饭', 'dining']),
  entry(Wine, '红酒', [life], ['酒', 'drink']),
  entry(Cake, '蛋糕', [life], ['甜点', 'dessert']),
  entry(Apple, '苹果', [life], ['水果', 'fruit']),
  entry(Pizza, '披萨', [life], ['意大利', 'food']),
  entry(IceCreamCone, '冰淇淋', [life], ['甜品', 'dessert']),
  entry(Leaf, '叶子', [life], ['植物', 'nature']),
  entry(Flower2, '花', [life], ['花卉', 'flower']),
  entry(House, '家', [life], ['住宅', '家庭', 'house']),
  entry(Gift, '礼物', [life], ['庆祝', 'present']),
  entry(ShoppingBag, '购物袋', [life], ['购物', 'shop']),
  entry(Baby, '宝宝', [life], ['孩子', 'child']),
  entry(Dog, '狗', [life], ['宠物', 'pet']),
  entry(Cat, '猫', [life], ['宠物', 'pet']),
  entry(Shirt, '衣服', [life], ['穿着', 'clothing']),
  entry(Sparkles, '闪光', [life], ['闪亮', 'sparkle']),
  entry(Moon, '月亮', [life], ['夜晚', 'night']),
  entry(UtensilsCrossed, '刀叉', [life], ['用餐', 'cutlery']),
  entry(PawPrint, '爪印', [life], ['宠物', 'paw']),
  entry(Briefcase, '公文包', [work], ['商务', 'business']),
  entry(Clock, '时钟', [work], ['时间', 'time']),
  entry(Target, '目标', [work], ['聚焦', 'goal']),
  entry(Kanban, '看板', [work], ['任务板', 'board']),
  entry(ListTodo, '待办', [work], ['清单', 'todo']),
  entry(Check, '完成', [work], ['勾选', 'done']),
  entry(Users, '团队', [work], ['成员', 'people']),
  entry(Mail, '邮件', [work], ['信件', 'email']),
  entry(Phone, '电话', [work], ['通话', 'call']),
  entry(Calculator, '计算器', [work], ['计算', 'math']),
  entry(Terminal, '终端', [work], ['命令行', 'console']),
  entry(Bug, '缺陷', [work], ['问题', 'debug']),
  entry(Cpu, '芯片', [work], ['处理器', 'hardware']),
  entry(Database, '数据库', [work], ['数据', 'storage']),
  entry(GitBranch, '分支', [work], ['版本', 'git']),
  entry(Settings, '设置', [work], ['配置', 'preferences']),
  entry(Wrench, '扳手', [work], ['工具', 'tool']),
  entry(ClipboardList, '清单', [work], ['列表', 'checklist']),
  entry(Presentation, '演示', [work], ['幻灯片', 'slides']),
];

const LUCIDE_ALIASES: Record<string, string> = {
  'code-2': 'code-xml',
  home: 'house',
  'wand-2': 'wand-sparkles',
};

const byName = new Map<string, BoardIconEntry>();
const byLegacy = new Map<string, BoardIconEntry>();
for (const icon of BOARD_ICONS) {
  if (byName.has(icon.name)) throw new Error('Duplicate board icon: ' + icon.name);
  byName.set(icon.name, icon);
  if (icon.legacy) {
    if (byLegacy.has(icon.legacy)) throw new Error('Duplicate legacy board icon: ' + icon.legacy);
    byLegacy.set(icon.legacy, icon);
  }
}

const folderMatch = byName.get('folder');
if (!folderMatch || byLegacy.size !== LEGACY_BOARD_ICON_NAMES.length) throw new Error('Board icon registry is incomplete');
const FOLDER: BoardIconEntry = folderMatch;

export const EMOJI_PRESETS: readonly EmojiPreset[] = [
  { value: '📚', label: '书', keywords: ['阅读', 'book'] },
  { value: '✏️', label: '铅笔', keywords: ['写作', 'pencil'] },
  { value: '📝', label: '笔记', keywords: ['记录', 'note'] },
  { value: '🎵', label: '音乐', keywords: ['歌曲', 'music'] },
  { value: '🎬', label: '电影', keywords: ['影片', 'film'] },
  { value: '🎨', label: '绘画', keywords: ['艺术', 'art'] },
  { value: '📷', label: '相机', keywords: ['照片', 'camera'] },
  { value: '🎧', label: '耳机', keywords: ['音频', 'audio'] },
  { value: '✈️', label: '飞机', keywords: ['旅行', 'travel'] },
  { value: '🗺️', label: '地图', keywords: ['导航', 'map'] },
  { value: '⛰️', label: '山', keywords: ['户外', 'mountain'] },
  { value: '⚽', label: '足球', keywords: ['运动', 'sport'] },
  { value: '☕', label: '咖啡', keywords: ['饮品', 'coffee'] },
  { value: '🍕', label: '披萨', keywords: ['食物', 'pizza'] },
  { value: '🍎', label: '苹果', keywords: ['水果', 'apple'] },
  { value: '🍰', label: '蛋糕', keywords: ['甜点', 'cake'] },
  { value: '🏠', label: '家', keywords: ['住宅', 'home'] },
  { value: '❤️', label: '爱心', keywords: ['喜欢', 'heart'] },
  { value: '⭐', label: '星星', keywords: ['收藏', 'star'] },
  { value: '🔥', label: '火焰', keywords: ['热门', 'fire'] },
  { value: '💡', label: '灵感', keywords: ['想法', 'idea'] },
  { value: '📁', label: '文件夹', keywords: ['文件', 'folder'] },
  { value: '💻', label: '电脑', keywords: ['代码', 'computer'] },
  { value: '📌', label: '图钉', keywords: ['标记', 'pin'] },
  { value: '🎯', label: '目标', keywords: ['聚焦', 'target'] },
  { value: '🚀', label: '火箭', keywords: ['发布', 'rocket'] },
  { value: '🌿', label: '植物', keywords: ['自然', 'plant'] },
  { value: '🌙', label: '月亮', keywords: ['夜晚', 'moon'] },
  { value: '☀️', label: '太阳', keywords: ['天气', 'sun'] },
  { value: '🎁', label: '礼物', keywords: ['庆祝', 'gift'] },
  { value: '🐶', label: '狗', keywords: ['宠物', 'dog'] },
  { value: '🐱', label: '猫', keywords: ['宠物', 'cat'] },
  { value: '🧠', label: '大脑', keywords: ['思考', 'brain'] },
  { value: '💼', label: '公文包', keywords: ['工作', 'work'] },
  { value: '🎓', label: '学士帽', keywords: ['学习', 'study'] },
  { value: '🧪', label: '实验', keywords: ['研究', 'lab'] },
  { value: '🎮', label: '游戏', keywords: ['娱乐', 'game'] },
  { value: '🌈', label: '彩虹', keywords: ['颜色', 'rainbow'] },
];

export const TEXT_PRESETS = ['1', '2', '3', '4', 'W', 'AI'] as const;
export const TEXT_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
export const TEXT_LETTERS = Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index));

function fallback(): ResolvedBoardIcon {
  return { kind: 'lucide', name: FOLDER.name, label: FOLDER.label, Icon: FOLDER.Icon };
}

function asLucide(icon: BoardIconEntry): ResolvedBoardIcon {
  return { kind: 'lucide', name: icon.name, label: icon.label, Icon: icon.Icon };
}

function findLucide(token: string): BoardIconEntry | undefined {
  return byName.get(token) ?? byName.get(LUCIDE_ALIASES[token] ?? '') ?? byLegacy.get(token);
}

function graphemes(value: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)].map(part => part.segment);
  }
  return [...value];
}

function isSingleEmoji(value: string): boolean {
  if (!value || value.length > 32 || graphemes(value).length !== 1) return false;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value);
}

function isBoardText(value: string): boolean {
  return /^[\p{L}\p{N}]{1,2}$/u.test(value);
}

function isAssetId(value: string): boolean {
  return value.length >= 1 && value.length <= 58 && !/[\s:]/.test(value)
    && value !== '__proto__' && !Object.hasOwn(Object.prototype, value);
}

export function boardIconValue(entry: BoardIconEntry): string {
  return entry.legacy ?? 'lucide:' + entry.name;
}

export function emojiIconValue(emoji: string): string | null {
  const value = emoji.trim();
  return isSingleEmoji(value) ? 'emoji:' + value : null;
}

export function textIconValue(text: string): string | null {
  const value = text.trim();
  return isBoardText(value) ? 'text:' + value : null;
}

export function resolveBoardIcon(icon: string): ResolvedBoardIcon {
  const raw = icon.trim();
  if (raw.startsWith('emoji:')) {
    const value = raw.slice(6).trim();
    return isSingleEmoji(value) ? { kind: 'emoji', value } : fallback();
  }
  if (raw.startsWith('text:')) {
    const value = raw.slice(5).trim();
    return isBoardText(value) ? { kind: 'text', value } : fallback();
  }
  if (raw.startsWith('asset:')) {
    const assetId = raw.slice(6).trim();
    return isAssetId(assetId) && raw.trim().length <= 64 ? { kind: 'asset', assetId } : fallback();
  }
  if (raw.startsWith('lucide:')) {
    const found = findLucide(raw.slice(7).trim().toLowerCase());
    return found ? asLucide(found) : fallback();
  }
  const legacy = byLegacy.get(raw);
  if (legacy) return asLucide(legacy);
  const named = findLucide(raw.toLowerCase());
  return named ? asLucide(named) : fallback();
}

export function searchBoardIcons(query: string, category?: BoardIconCategory): readonly BoardIconEntry[] {
  const needle = query.trim().toLowerCase();
  return BOARD_ICONS.filter(icon => {
    if (category && !icon.categories.includes(category)) return false;
    if (!needle) return true;
    const haystack = [icon.name, icon.name.replaceAll('-', ' '), icon.label, icon.legacy ?? '', ...icon.keywords]
      .join('\n')
      .toLowerCase();
    return haystack.includes(needle);
  });
}

function isHexColor(value: string): boolean {
  return value.length === 7 && value.charCodeAt(0) === 35 && /^[0-9a-f]{6}$/i.test(value.slice(1));
}

export function resolveBoardColorStyle(iconColor: string): string {
  if ((BOARD_ICON_COLOR_PRESETS as readonly string[]).includes(iconColor)) return 'var(--icon-' + iconColor + ')';
  if (isHexColor(iconColor)) return iconColor.toLowerCase();
  return 'var(--icon-slate)';
}
