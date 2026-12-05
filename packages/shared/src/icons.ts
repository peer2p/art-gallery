import {
  AlertCircle,
  AlertTriangle,
  Armchair,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  BarChart3,
  Bell,
  BookOpen,
  Box,
  Brush,
  Calendar,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  Columns3,
  Compass,
  Copy,
  Cpu,
  Crop,
  DoorOpen,
  Download,
  Euro,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileDown,
  FileText,
  FolderUp,
  Frame,
  GalleryHorizontalEnd,
  Glasses,
  Globe,
  Grid3x3,
  HardDrive,
  Hash,
  Headphones,
  Heart,
  HelpCircle,
  Home,
  Image,
  Info,
  Keyboard,
  Landmark,
  Layers,
  Link2,
  List,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Mouse,
  Move,
  Music,
  Palette,
  Pause,
  Phone,
  Pin,
  Pipette,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Ruler,
  Save,
  Scan,
  Send,
  Shapes,
  Share2,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Type,
  Upload,
  User,
  Users,
  Video,
  Volume1,
  Volume2,
  VolumeX,
  Wand2,
  X,
  type IconNode,
} from 'lucide';

export const APP_ICONS = {
  // Entities
  'bar-chart': BarChart3,
  landmark: Landmark,
  exhibitions: GalleryHorizontalEnd,
  box: Box,
  users: Users,
  user: User,
  image: Image,
  frame: Frame,
  columns: Columns3,
  armchair: Armchair,
  layers: Layers,
  'message-square': MessageSquare,
  bell: Bell,

  // Cross-cutting properties
  'alert-circle': AlertCircle,
  'alert-triangle': AlertTriangle,
  type: Type,
  link: Link2,
  'file-text': FileText,
  ruler: Ruler,
  palette: Palette,
  'badge-check': BadgeCheck,
  euro: Euro,
  calendar: Calendar,
  brush: Brush,
  hash: Hash,
  copy: Copy,
  mail: Mail,
  phone: Phone,
  globe: Globe,
  'map-pin': MapPin,
  clock: Clock,
  shapes: Shapes,
  pin: Pin,
  eye: Eye,
  'eye-off': EyeOff,
  cpu: Cpu,
  'refresh-cw': RefreshCw,
  'hard-drive': HardDrive,
  file: File,
  heart: Heart,
  maximize: Maximize2,
  minimize: Minimize2,
  move: Move,
  'rotate-cw': RotateCw,
  'rotate-ccw': RotateCcw,
  music: Music,
  sun: Sun,
  lock: Lock,

  // Actions & navigation
  'arrow-left': ArrowLeft,
  'arrow-right': ArrowRight,
  'arrow-up': ArrowUp,
  'arrow-down': ArrowDown,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  play: Play,
  pause: Pause,
  'volume-2': Volume2,
  'volume-1': Volume1,
  'volume-x': VolumeX,
  glasses: Glasses,
  trash: Trash2,
  plus: Plus,
  save: Save,
  x: X,
  check: Check,
  upload: Upload,
  'folder-up': FolderUp,
  crop: Crop,
  sliders: SlidersHorizontal,
  'help-circle': HelpCircle,
  info: Info,
  home: Home,
  list: List,
  mouse: Mouse,
  'external-link': ExternalLink,
  'log-out': LogOut,
  send: Send,
  'shopping-bag': ShoppingBag,
  compass: Compass,
  sparkles: Sparkles,
  wand: Wand2,
  pipette: Pipette,
  scan: Scan,
  grid: Grid3x3,
  'door-open': DoorOpen,
  keyboard: Keyboard,
  'share-2': Share2,
  'qr-code': QrCode,
  download: Download,
  headphones: Headphones,
  video: Video,
  mic: Mic,
  'mic-off': MicOff,
  'book-open': BookOpen,
  'file-down': FileDown,
  clapperboard: Clapperboard,
  camera: Camera,
  smartphone: Smartphone,
} as const satisfies Record<string, IconNode>;

export type AppIconName = keyof typeof APP_ICONS;

export type EntityIconKey =
  | 'dashboard'
  | 'gallerists'
  | 'exhibitions'
  | 'galleries'
  | 'artists'
  | 'artworks'
  | 'frames'
  | 'pedestals'
  | 'decorations'
  | 'textures'
  | 'inquiries'
  | 'sales'
  | 'subscribers'
  | 'users'
  | 'emailTemplates'
  | 'settings';

/**
 * Consistent Lucide icon mapping for every backoffice entity (used in nav, form headers, and list titles).
 */
export const ENTITY_ICON_MAP: Record<EntityIconKey, AppIconName> = {
  dashboard: 'bar-chart',
  gallerists: 'landmark',
  exhibitions: 'exhibitions',
  galleries: 'box',
  artists: 'users',
  artworks: 'image',
  frames: 'frame',
  pedestals: 'columns',
  decorations: 'armchair',
  textures: 'layers',
  inquiries: 'message-square',
  sales: 'euro',
  subscribers: 'bell',
  users: 'user',
  emailTemplates: 'mail',
  settings: 'sliders',
};

/**
 * Cross-cutting property icon mapping: shared concepts (name/title, slug, dimensions,
 * colors, status, email, dates, etc.) always resolve to the same Lucide icon across all entities.
 */
export const PROPERTY_ICON_MAP: Record<string, AppIconName> = {
  // Identity & text
  name: 'type',
  title: 'type',
  subtitle: 'type',
  slug: 'link',
  workNumber: 'hash',
  description: 'file-text',
  shortBio: 'file-text',
  bio: 'file-text',
  introHtml: 'file-text',
  imprintHtml: 'file-text',
  internalNotes: 'file-text',
  message: 'message-square',

  // Classification & status
  kind: 'shapes',
  type: 'shapes',
  modelType: 'shapes',
  profileShape: 'shapes',
  shape: 'shapes',
  layoutType: 'grid',
  proceduralKind: 'shapes',
  saleStatus: 'badge-check',
  status: 'badge-check',
  isActive: 'badge-check',
  placed: 'pin',

  // Dimensions & geometry
  dimensions: 'ruler',
  widthCm: 'ruler',
  heightCm: 'ruler',
  depthCm: 'ruler',
  widthMeters: 'ruler',
  depthMeters: 'ruler',
  heightMeters: 'ruler',
  profileWidthCm: 'ruler',
  profileDepthCm: 'ruler',
  paddingCm: 'ruler',
  matboardWidthCm: 'ruler',
  cornerRadiusMm: 'ruler',
  decalWidthMeters: 'ruler',
  decalHeightMeters: 'ruler',
  scale: 'maximize',
  alignX: 'move',
  alignZ: 'move',
  rotationYDeg: 'rotate-cw',

  // Color & material
  color: 'palette',
  canvasColor: 'palette',
  albedoColor: 'palette',
  matboardColor: 'palette',
  primaryColor: 'palette',
  accentColor: 'palette',
  backgroundColor: 'palette',
  surfaceColor: 'palette',
  textColor: 'palette',
  buttonColor: 'palette',
  buttonTextColor: 'palette',
  skirtingColor: 'palette',
  decalTintColor: 'palette',
  material: 'palette',
  frameMaterial: 'palette',

  // Art & commerce metadata
  medium: 'brush',
  year: 'calendar',
  editionSize: 'copy',
  edition: 'copy',
  priceEur: 'euro',
  price: 'euro',
  likes: 'heart',

  // People & contact
  artist: 'user',
  artistId: 'user',
  ownerName: 'user',
  visitorName: 'user',
  email: 'mail',
  contactEmail: 'mail',
  visitorEmail: 'mail',
  phone: 'phone',
  contactPhone: 'phone',
  website: 'globe',
  externalBuyUrl: 'external-link',
  externalLinks: 'globe',
  location: 'map-pin',
  address: 'map-pin',
  openingHours: 'clock',
  createdAt: 'clock',

  // Relations & assets
  gallery: 'box',
  galleryId: 'box',
  defaultFrame: 'frame',
  defaultFrameId: 'frame',
  frame: 'frame',
  defaultPedestal: 'columns',
  defaultPedestalId: 'columns',
  pedestal: 'columns',
  preview: 'eye',
  originalFilename: 'file',
  filename: 'file',
  file: 'file',
  assetFile: 'upload',
  modelFile: 'box',
  sizeBytes: 'hard-drive',
  audio: 'music',
  lighting: 'sun',
  password: 'lock',
};

export interface RenderIconOptions {
  size?: number;
  strokeWidth?: number;
  className?: string;
}

function escapeAttr(value: string | number | undefined): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/**
 * Renders a Lucide icon synchronously as an accessible inline `<svg>` string.
 */
export function renderIcon(name: AppIconName, options: RenderIconOptions = {}): string {
  const iconNode = APP_ICONS[name];
  const size = options.size ?? 16;
  const strokeWidth = options.strokeWidth ?? 1.9;
  const cls = options.className ? `ag-icon ${options.className}` : 'ag-icon';

  const children = iconNode
    .map(([tag, attrs]) => {
      const attrStr = Object.entries(attrs)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${k}="${escapeAttr(v)}"`)
        .join(' ');
      return `<${tag} ${attrStr}/>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" class="${escapeAttr(cls)}" aria-hidden="true">${children}</svg>`;
}

/**
 * Returns the Lucide icon name for a backoffice entity section.
 */
export function getEntityIconName(entity: EntityIconKey): AppIconName {
  return ENTITY_ICON_MAP[entity];
}

/**
 * Renders the Lucide icon for a backoffice entity section.
 */
export function renderEntityIcon(entity: EntityIconKey, options?: RenderIconOptions): string {
  return renderIcon(ENTITY_ICON_MAP[entity], options);
}

/**
 * Resolves the cross-cutting Lucide icon name for a property or column key, if mapped.
 */
export function getPropertyIconName(propertyKey: string): AppIconName | null {
  return PROPERTY_ICON_MAP[propertyKey] ?? null;
}

/**
 * Renders the cross-cutting Lucide icon for a property or column key (or empty string if unmapped).
 */
export function renderPropertyIcon(propertyKey: string, options?: RenderIconOptions): string {
  const iconName = getPropertyIconName(propertyKey);
  if (!iconName) return '';
  return renderIcon(iconName, { size: 14, ...options });
}
