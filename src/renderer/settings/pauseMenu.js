import { ACTIONS, eventKey, keyLabel } from './preferences.js';

export class PauseMenu {
  constructor({ dialog, canPause, preferences, onPause, onVolume, onTutorial, onTitle }) {
    this.dialog = dialog;
    this.canPause = canPause;
    this.preferences = preferences;
    this.onPause = onPause;
    this.onVolume = onVolume;
    this.binding = null;
    this.home = dialog.querySelector('[data-view=home]');
    this.settings = dialog.querySelector('[data-view=settings]');
    this.resumeButton = dialog.querySelector('[data-resume]');
    this.settingsButton = dialog.querySelector('[data-settings]');
    this.backButton = dialog.querySelector('[data-back]');
    this.returnView = dialog.querySelector('[data-view=return]');
    this.titleButton = dialog.querySelector('[data-title]');
    this.stayButton = dialog.querySelector('[data-stay]');
    this.confirmTitleButton = dialog.querySelector('[data-confirm-title]');
    this.leaving = false;
    this.status = dialog.querySelector('[role=status]');
    this.keyRows = new Map();
    for (const [id, label] of ACTIONS) {
      const row = document.createElement('div');
      row.className = 'pause-key-row';
      const text = document.createElement('span');
      text.textContent = label;
      const button = document.createElement('button');
      button.type = 'button';
      button.addEventListener('click', () => {
        this.binding = id;
        this.drawKeys();
        this.status.textContent = '按下新键，Esc 取消。数字键留给操作菜单。';
      });
      row.append(text, button);
      dialog.querySelector('[data-key-list]').append(row);
      this.keyRows.set(id, { button, label });
    }
    this.sliders = [...dialog.querySelectorAll('[data-volume]')];
    for (const slider of this.sliders) {
      slider.addEventListener('input', () => {
        const saved = preferences.setVolume(slider.dataset.volume, Number(slider.value) / 100);
        this.onVolume(preferences.volumes);
        this.drawVolumes();
        if (!saved) this.status.textContent = '设置只在本次运行生效：无法写入本地设置。';
      });
    }
    this.resumeButton.addEventListener('click', () => dialog.close());
    dialog.querySelector('[data-tutorial]')?.addEventListener('click', () => {
      dialog.close();
      onTutorial?.();
    });
    this.titleButton?.addEventListener('click', () => {
      this.home.hidden = true;
      this.settings.hidden = true;
      this.returnView.hidden = false;
      this.status.textContent = '';
      this.stayButton.focus();
    });
    this.stayButton?.addEventListener('click', () => this.backFromTitle());
    this.confirmTitleButton?.addEventListener('click', async () => {
      if (this.leaving) return;
      this.leaving = true;
      this.confirmTitleButton.disabled = this.stayButton.disabled = true;
      try { await onTitle(); }
      catch (error) {
        this.leaving = false;
        this.confirmTitleButton.disabled = this.stayButton.disabled = false;
        this.status.textContent = error.message || '未能返回主菜单，请重试。';
        this.stayButton.focus();
      }
    });
    this.settingsButton.addEventListener('click', () => this.showSettings(true));
    this.backButton.addEventListener('click', () => this.showSettings(false));
    dialog.querySelector('[data-reset]').addEventListener('click', () => {
      this.binding = null;
      const saved = preferences.reset();
      this.onVolume(preferences.volumes);
      this.drawKeys();
      this.drawVolumes();
      this.status.textContent = saved ? '已恢复默认设置。' : '已恢复默认，但无法写入本地设置。';
    });
    dialog.addEventListener('cancel', e => { e.preventDefault(); this.escape(); });
    dialog.addEventListener('close', () => this.onPause(false));
  }
  get active() { return this.dialog.open; }
  open() {
    if (!this.canPause() || this.active) return false;
    this.showSettings(false, false);
    this.dialog.showModal();
    this.resumeButton.focus();
    this.onPause(true);
    return true;
  }
  showSettings(value, moveFocus = true) {
    this.binding = null;
    this.home.hidden = value;
    this.settings.hidden = !value;
    if (this.returnView) this.returnView.hidden = true;
    this.status.textContent = '';
    if (value) { this.drawKeys(); this.drawVolumes(); }
    if (moveFocus) (value ? this.backButton : this.settingsButton).focus();
  }
  drawKeys() {
    for (const [id, { button, label }] of this.keyRows) {
      const value = keyLabel(this.preferences.bindings[id]);
      button.textContent = this.binding === id ? '请按键…' : value;
      button.setAttribute('aria-label', label + '：' + value);
    }
  }
  drawVolumes() {
    for (const slider of this.sliders) {
      const percent = String(Math.round(this.preferences.volumes[slider.dataset.volume] * 100));
      slider.value = percent;
      slider.parentElement.querySelector('output').textContent = percent + '%';
    }
  }
  backFromTitle() {
    this.showSettings(false, false);
    this.titleButton.focus();
  }
  escape() {
    if (this.leaving) return;
    if (this.returnView && !this.returnView.hidden) {
      this.backFromTitle();
    } else if (this.binding) {
      this.binding = null;
      this.drawKeys();
      this.status.textContent = '已取消改键。';
    } else if (!this.settings.hidden) {
      this.showSettings(false);
    } else {
      this.dialog.close();
    }
  }
  handleKey(e) {
    if (!this.active) return false;
    const key = eventKey(e);
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) this.escape();
    } else if (this.binding && e.key !== 'Tab') {
      e.preventDefault();
      if (!e.repeat && !e.isComposing) {
        const result = this.preferences.bind(this.binding, key);
        if (result.ok) {
          this.binding = null;
          this.drawKeys();
          this.status.textContent = result.saved ? '键位已保存。' : '键位只在本次运行生效：无法写入本地设置。';
        } else {
          const name = this.keyRows.get(result.existing)?.label;
          this.status.textContent = name ? '该按键已用于「' + name + '」。请换一个按键。'
            : '该按键保留或不支持，请换一个按键。';
        }
      }
    } else if (e.key === 'Tab' && this.binding) {
      this.binding = null;
      this.drawKeys();
      this.status.textContent = '已取消改键。';
    }
    return true;
  }
}
