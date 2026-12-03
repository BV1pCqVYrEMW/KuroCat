import * as PIXI from 'pixi.js';
import { Live2DModel } from 'pixi-live2d-display/cubism4';

// pixi-live2d-display needs an explicit ticker before any model can update its
// motion/physics state; without it the model loads but never draws a frame.
Live2DModel.registerTicker(PIXI.Ticker);
import type { Live2DManifest, Live2DModelEntry, Live2DNameMap, Live2DStatusKind } from './live2dTypes';

const MANIFEST_URL = 'models/manifest.json';

const STATUS_EXPRESSIONS: Record<string, string[]> = {
  thinking: ['呆呆', '问号', '思考'],
  working: ['星星眼', '开心', '喵喵手'],
  waiting: ['感叹号', '问号', '流汗'],
  error: ['晕晕', '流汗', '悲伤', '哭'],
  done: ['开心', '星星眼', '心跳', '双手比耶'],
};

const STATUS_MOTIONS: Record<string, string[]> = {
  working: ['chuipaopao', '舔泡泡', '喷水', '喵喵手'],
  done: ['自拍简单', '自拍', '双手比耶', '番茄酱'],
  error: ['喷水', '开盖'],
};

const IDLE_REPLAY_MS = 6000;
const EXPRESSION_HOLD_MS = 2600;

function pickByKeywords(map: Record<string, string>, keywords: string[]): string | undefined {
  const entries = Object.entries(map);
  for (const kw of keywords) {
    const hit = entries.find(([, original]) => String(original).includes(kw));
    if (hit) return hit[0];
  }
  return undefined;
}

export class Live2DPet {
  public readonly canvas: HTMLCanvasElement;
  private app: PIXI.Application;
  private model: Live2DModel | null = null;
  private manifest: Live2DManifest = { version: 1, models: [] };
  private nameMap: Live2DNameMap = { motions: {}, expressions: {}, textures: {} };
  private modelId = '';
  private idleTimer: number | null = null;
  private expressionTimer: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private destroyed = false;
  private ready = false;
  private onTapHandler: (() => void) | null = null;

  private constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.app = new PIXI.Application({
      view: canvas,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      width: Math.max(1, canvas.clientWidth || 420),
      height: Math.max(1, canvas.clientHeight || 440),
    });
  }

  public static async create(canvas: HTMLCanvasElement, modelId?: string): Promise<Live2DPet> {
    const pet = new Live2DPet(canvas);
    try {
      await pet.load(modelId);
      pet.ready = true;
      return pet;
    } catch (err) {
      pet.destroy();
      throw err;
    }
  }

  public static async listModels(): Promise<Live2DModelEntry[]> {
    const manifest = await Live2DPet.fetchManifest();
    return manifest.models;
  }

  public isReady(): boolean {
    return this.ready && !this.destroyed;
  }

  public getModelId(): string {
    return this.modelId;
  }

  private static async fetchManifest(): Promise<Live2DManifest> {
    try {
      const res = await fetch(MANIFEST_URL, { cache: 'no-store' });
      if (!res.ok) return { version: 1, models: [] };
      const parsed = (await res.json()) as Live2DManifest;
      if (!parsed || !Array.isArray(parsed.models)) return { version: 1, models: [] };
      return parsed;
    } catch {
      return { version: 1, models: [] };
    }
  }

  private async load(preferredModelId?: string): Promise<void> {
    const core = (window as unknown as { Live2DCubismCore?: unknown }).Live2DCubismCore;
    if (!core) throw new Error('Live2D Cubism Core is not loaded');
    this.manifest = await Live2DPet.fetchManifest();
    if (!this.manifest.models.length) {
      throw new Error('No Live2D model imported (public/models/manifest.json is empty)');
    }
    const entry =
      this.manifest.models.find((m) => m.id === preferredModelId) || this.manifest.models[0];
    this.modelId = entry.id;
    const modelUrl = '/' + entry.model3.replace(/^\//, '');
    const nameMapUrl = '/' + entry.model3.replace(/model3\.json$/i, 'name-map.json').replace(/^\//, '');
    try {
      const mapRes = await fetch(nameMapUrl, { cache: 'no-store' });
      if (mapRes.ok) this.nameMap = (await mapRes.json()) as Live2DNameMap;
    } catch {
      // name map is optional
    }

    const model = (await Live2DModel.from(modelUrl, { autoInteract: false })) as Live2DModel;
    this.model = model;
    this.app.stage.addChild(model);
    this.layout();
    model.on('hit', (areas: string[]) => {
      if (areas.length && this.onTapHandler) this.onTapHandler();
    });
    this.watchResize();
    this.startIdleLoop();
  }

  private watchResize(): void {
    if (typeof ResizeObserver === 'undefined') return;
    this.resizeObserver = new ResizeObserver(() => this.layout());
    this.resizeObserver.observe(this.canvas);
  }

  public layout(): void {
    if (!this.model || this.destroyed) return;
    const width = Math.max(1, this.canvas.clientWidth || 420);
    const height = Math.max(1, this.canvas.clientHeight || 440);
    this.app.renderer.resize(width, height);
    const bounds = this.model.getLocalBounds();
    const scale = Math.min(width / (bounds.width || 1), height / (bounds.height || 1)) * 0.96;
    this.model.scale.set(scale);
    this.model.x = width / 2;
    this.model.y = height;
  }

  public setTapHandler(handler: (() => void) | null): void {
    this.onTapHandler = handler;
  }

  private startIdleLoop(): void {
    this.stopIdleLoop();
    this.idleTimer = window.setInterval(() => this.playIdleMotion(), IDLE_REPLAY_MS);
    this.playIdleMotion();
  }

  private stopIdleLoop(): void {
    if (this.idleTimer !== null) {
      window.clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private playIdleMotion(): void {
    if (!this.model || this.destroyed) return;
    try {
      void this.model.motion('Idle', 0, 1);
    } catch {
      // ignore missing idle motion
    }
  }

  private playGroupByKeywords(keywords: string[]): void {
    if (!this.model) return;
    const group = pickByKeywords(this.nameMap.motions, keywords);
    if (!group) return;
    try {
      void this.model.motion(group, 0, 2);
    } catch {
      // ignore
    }
  }

  private applyExpressionByName(name: string): void {
    if (!this.model) return;
    try {
      void this.model.expression(name);
    } catch {
      // ignore unknown expression
    }
  }

  private resetExpressionSoon(): void {
    if (this.expressionTimer !== null) window.clearTimeout(this.expressionTimer);
    this.expressionTimer = window.setTimeout(() => {
      this.expressionTimer = null;
      const manager = (this.model as unknown as {
        internalModel?: { motionManager?: { expressionManager?: { resetExpression?: () => void } } };
      })?.internalModel?.motionManager?.expressionManager;
      try {
        manager?.resetExpression?.();
      } catch {
        // ignore
      }
    }, EXPRESSION_HOLD_MS);
  }

  public setStatus(kind: Live2DStatusKind): void {
    if (!this.model || this.destroyed) return;
    const expressions = STATUS_EXPRESSIONS[kind];
    if (expressions) {
      const picked = pickByKeywords(this.nameMap.expressions, expressions);
      if (picked) {
        this.applyExpressionByName(this.nameMap.expressions[picked]);
        this.resetExpressionSoon();
      }
    }
    const motions = STATUS_MOTIONS[kind];
    if (motions) this.playGroupByKeywords(motions);
    if (kind === 'idle') this.playIdleMotion();
  }

  public handleAgentEvent(payload: { kind?: string; status?: string; text?: string } | null | undefined): void {
    if (!payload || !this.model) return;
    const raw = String(payload.status || '').toLowerCase();
    if (
      raw === 'working' ||
      raw === 'thinking' ||
      raw === 'waiting' ||
      raw === 'done' ||
      raw === 'error' ||
      raw === 'idle'
    ) {
      this.setStatus(raw as Live2DStatusKind);
    }
  }

  public playRandomInteraction(): void {
    const names = Object.values(this.nameMap.expressions);
    if (!names.length || !this.model) return;
    const name = names[Math.floor(Math.random() * names.length)];
    this.applyExpressionByName(name);
    this.resetExpressionSoon();
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.ready = false;
    this.stopIdleLoop();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.expressionTimer !== null) {
      window.clearTimeout(this.expressionTimer);
      this.expressionTimer = null;
    }
    try {
      this.model?.destroy();
    } catch {
      // ignore
    }
    this.model = null;
    try {
      this.app.destroy(false, { children: true, texture: false, baseTexture: false });
    } catch {
      // ignore
    }
  }
}
