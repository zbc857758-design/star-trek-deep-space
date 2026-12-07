import { keyLabel } from './preferences.js';

export const TUTORIAL_KEY = 'st-deep-space.first-officer.v1';
export const shouldOfferTutorial = ({ interactive, online, autoShip }) => interactive && !online && !autoShip;

export function bridgeLessons(bindings) {
  const k = id => keyLabel(bindings[id]);
  return [
    { title: '接管舰桥', briefing: `舰长，我是您的大副。用 ${k('pitchDown')} / ${k('pitchUp')} 俯仰，${k('rollLeft')} / ${k('rollRight')} 滚转，${k('yawLeft')} / ${k('yawRight')} 偏航。轻点一下，熟悉舰首的响应。` },
    { title: '低速机动', briefing: `我建议先用常规推进。${k('throttleUp')} / ${k('throttleDown')} 调节档位，回到 0 档停止继续推力；${k('rcsUp')}、${k('rcsDown')}、${k('rcsLeft')}、${k('rcsRight')} 做近距离平移。` },
    { title: '在星图设定航线', briefing: '舰长，打开星图，选一颗天体，再按「曲速导航」；如果目标是调查航点，直接点航点。航线设好后让舰首先对准，已停靠时请先离泊。', map: true },
    { title: '执行曲速航行', briefing: `航线对准后，按 ${k('warp')} 启动曲速；再次按下可退出。到达目标附近会自动减速。舰长，接下来由您指挥。` },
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
    this.line.textContent = lesson?.briefing ?? '舰长，我是您的大副。需要的话，我可以带您过一遍操舰和曲速导航。您也可以直接开始飞行。';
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
