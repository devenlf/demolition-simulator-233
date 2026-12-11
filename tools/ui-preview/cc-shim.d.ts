// 只给 tsconfig.ui.json 类型检查用：ui/ 和 minidom/ 里 import 'cc' 的几个名字（真构建时用 Cocos 的声明）。
declare module 'cc' {
  export const sys: any
  export const view: any
  export const director: any
  export class Camera { static [k: string]: any; [k: string]: any }
  export class Canvas { static [k: string]: any; [k: string]: any }
  export class Layers { static [k: string]: any }
  export class Node { constructor(name?: string); static [k: string]: any; [k: string]: any }
  export class Rect { constructor(...a: any[]); [k: string]: any }
  export class Sprite { static [k: string]: any; [k: string]: any }
  export class SpriteFrame { static [k: string]: any; [k: string]: any }
  export class Texture2D { static [k: string]: any; [k: string]: any }
  export class UITransform { static [k: string]: any; [k: string]: any }
}
