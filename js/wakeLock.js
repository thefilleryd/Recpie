export class WakeLockManager {
  constructor(onStatusChange) {
    this.sentinel = null;
    this.wanted = false;
    this.onStatusChange = typeof onStatusChange === 'function' ? onStatusChange : () => {};
    this._handleVisibility = this._handleVisibility.bind(this);
    document.addEventListener('visibilitychange', this._handleVisibility);
  }

  isSupported() {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  isActive() {
    return Boolean(this.sentinel && !this.sentinel.released);
  }

  async enable() {
    this.wanted = true;
    if (!this.isSupported()) {
      this.onStatusChange({ supported: false, active: false, wanted: true });
      return false;
    }
    if (this.isActive()) {
      this.onStatusChange({ supported: true, active: true, wanted: true });
      return true;
    }
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      this.sentinel.addEventListener('release', () => {
        this.onStatusChange({ supported: true, active: this.isActive(), wanted: this.wanted });
      });
      this.onStatusChange({ supported: true, active: true, wanted: true });
      return true;
    } catch {
      this.onStatusChange({ supported: true, active: false, wanted: true });
      return false;
    }
  }

  async disable() {
    this.wanted = false;
    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {
        // Ignore release errors
      }
      this.sentinel = null;
    }
    this.onStatusChange({ supported: this.isSupported(), active: false, wanted: false });
  }

  async _handleVisibility() {
    if (document.visibilityState === 'visible' && this.wanted && !this.isActive()) {
      await this.enable();
    }
  }

  destroy() {
    document.removeEventListener('visibilitychange', this._handleVisibility);
    this.disable();
  }
}
