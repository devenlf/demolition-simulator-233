// 界面预览用的 'cc' 运行时替身（esbuild 把 'cc' 指到这里）：dom-env.ts 只用到 sys.platform。
export const sys: any = { platform: 'WEB_MOBILE', Platform: { BYTEDANCE_MINI_GAME: 'BYTEDANCE', WECHAT_GAME: 'WECHAT' } }
export const view: any = {}
export const director: any = {}
export class Camera {}
export class Canvas {}
export class Layers {}
export class Node {}
export class Rect {}
export class Sprite {}
export class SpriteFrame {}
export class Texture2D {}
export class UITransform {}
