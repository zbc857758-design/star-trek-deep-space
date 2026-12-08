import { keyLabel } from './preferences.js';

export const TUTORIAL_KEY = 'st-deep-space.first-officer.v1';
export const shouldOfferTutorial = ({ interactive, online, autoShip }) => interactive && !online && !autoShip;

export function bridgeLessons(bindings) {
  const k = id => keyLabel(bindings[id]);
  return [
    { title: '接管舰桥', briefing: `舰长，我是您的大副。用 ${k('pitchDown')} / ${k('pitchUp')} 俯仰，${k('rollLeft')} / ${k('rollRight')} 滚转，${k('yawLeft')} / ${k('yawRight')} 偏航。先轻点一个方向，观察舰首，再松手。` },
    { title: '看清舰外与仪表', briefing: `按住鼠标左键拖动可环看舰体，滚轮拉近或拉远，${k('resetCamera')} 复位镜头。改变镜头不会转动舰首。起航前先看仪表的航速、离地高度和曲速状态，并留意眼前是否有障碍。` },
    { title: '常规推进与 RCS', briefing: `${k('throttleUp')} / ${k('throttleDown')} 调整常规推进，负档会倒退。按住 ${k('rcsUp')} / ${k('rcsDown')} / ${k('rcsLeft')} / ${k('rcsRight')} 上下左右平移，${k('rcsFwd')} / ${k('rcsBack')} 前后微调。试着加一档再回 0，观察航速逐渐降下来。` },
    { title: '高速脉冲与制动', briefing: `在远离星球和其他舰船的空域，按 ${k('impulseMode')} 切换至高速脉冲，用 ${k('throttleUp')} / ${k('throttleDown')} 调档，${k('impulseToggle')} 启动或制动。也可回到舰桥操作菜单按 1 → 1 选「引擎 → 停档 / 制动」。停档不是瞬停，等航速降下后再近距离机动。` },
    { title: '在星图设定航线', briefing: '打开星图，选天体，再点「曲速导航」；调查航点则可在星图直接点选。设置航线不等于启动曲速：先核对目标名称，等状态显示「已对准」。若还在泊位，请先离泊。', map: true },
    { title: '设定曲速因子', briefing: '点顶部「曲速」快捷按钮，再点「曲速因子」，直接输入 5.5 这样的数字，按 Enter 保存。也可从舰桥操作菜单按 1 → 4 → 1 打开输入框。因子越高，巡航越快；保存数值不会自动起航。' },
    { title: '执行曲速与抵达', briefing: `舰首对准航线后，按 ${k('warp')} 启动曲速；蓄力阶段再按可取消，航行中再按可退出。有目标时舰船会在接近时自动减速并停止曲速。看到「已抵达」再决定测绘、入轨或换航点，别马上再按一次。`, map: true },
    { title: '入轨与退出轨道', briefing: '靠近目标天体后，回到舰桥操作菜单并按 3 打开「导航」。可用 2 设定轨道高度（公里），再用 1 请求入轨。先核对最近天体是不是目标，等舰桥显示「已进入圆轨道」；需要离开时用 3「脱离轨道」。' },
    { title: '船坞对接与离泊', briefing: '减速接近船坞后，从舰桥操作菜单按 5 打开「对接」。有本舰接口时先挑空闲接口，再选目标与对方接口；自动接近时不要照常打舵。停靠后从同一个菜单选「解除对接」，再确认引导完成，才能加速或启动曲速。' },
    { title: '科研训练：扫描与上传', briefing: '科研训练在标题界面的「银河探索 · 训练远征」，不是普通「进入舰桥」。入场后选「设置月球航线」，抵达并退出曲速，等「扫描月球」可用再点。随后点「舰上上传月球测绘」，不用返航；上传成功后会解锁深空调查。', map: true },
    { title: '由您指挥', briefing: '科研面板会提示下一处航点以及何时能扫描或上传。前往新地点前先确认补给、航速和当前任务。随时按 Esc 暂停；可以调整键位，或用「大副 · 新手教程」重新选读。舰长，接下来由您指挥。' },
  ];
}

export class FirstOfficerTutorial {
  constructor({ panel, preferences, storage, openMap }) {
    this.panel = panel;
    this.preferences = preferences;
    this.storage = storage;
    this.openMap = openMap;
    this.step = -1;
    this.stopped = false;
    this.title = panel.querySelector('[data-tut-title]');
    this.line = panel.querySelector('[data-tut-line]');
    this.progress = panel.querySelector('[data-tut-progress]');
    this.prev = panel.querySelector('[data-tut-prev]');
    this.next = panel.querySelector('[data-tut-next]');
    this.skip = panel.querySelector('[data-tut-skip]');
    this.map = panel.querySelector('[data-tut-map]');
    this.prev.addEventListener('click', () => this.show(this.step - 1));
    this.next.addEventListener('click', () => {
      if (this.step >= bridgeLessons(this.preferences.bindings).length - 1) this.dismiss('complete');
      else this.show(this.step + 1);
    });
    this.skip.addEventListener('click', () => this.dismiss('skipped'));
    this.map.addEventListener('click', () => this.openMap());
    // Prevent Space on a focused tutorial button from firing a phaser.
    panel.addEventListener('keydown', e => {
      if ((e.key === ' ' || e.key === 'Enter') && e.target?.tagName === 'BUTTON') e.stopPropagation();
    });
  }
  offer() {
    if (this.stopped) return false;
    try {
      const status = this.storage?.getItem(TUTORIAL_KEY);
      if (status === 'skipped' || status === 'complete') return false;
    } catch { /* unavailable browser storage: stay optional for this session */ }
    this.show();
    return true;
  }
  reopen() { this.show(0); }
  show(step = -1) {
    const lessons = bridgeLessons(this.preferences.bindings);
    this.step = Math.max(-1, Math.min(lessons.length - 1, step));
    this.panel.hidden = false;
    this.refresh();
  }
  refresh() {
    if (this.panel.hidden) return;
    const lessons = bridgeLessons(this.preferences.bindings);
    const lesson = lessons[this.step];
    this.title.textContent = lesson?.title ?? '大副的首次引导';
    this.line.textContent = lesson?.briefing ?? '舰长，我是您的大副。我可以带您从操舰、制动和曲速学到入轨、靠泊与科研。每节都能前后翻阅，也可以直接开始飞行。';
    this.progress.textContent = lesson ? `${this.step + 1} / ${lessons.length}` : '选修';
    this.prev.hidden = this.step <= 0;
    this.map.hidden = !lesson?.map;
    this.next.textContent = !lesson ? '开始引导' : this.step === lessons.length - 1 ? '完成' : '下一步';
    this.skip.textContent = lesson ? '跳过教程' : '跳过';
  }
  dismiss(status) {
    this.stopped = true;
    this.panel.hidden = true;
    try { this.storage?.setItem(TUTORIAL_KEY, status); } catch { /* not a game-save write */ }
  }
}
