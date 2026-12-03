export interface Live2DModelEntry {
  id: string;
  displayName: string;
  model3: string;
  icon?: string;
  motionCount?: number;
  expressionCount?: number;
}

export interface Live2DManifest {
  version: number;
  models: Live2DModelEntry[];
}

export interface Live2DNameMap {
  motions: Record<string, string>;
  expressions: Record<string, string>;
  textures: Record<string, string>;
}

export type Live2DStatusKind = 'working' | 'thinking' | 'waiting' | 'done' | 'error' | 'idle';
