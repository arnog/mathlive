import { deepActiveElement } from '../events/utils';
import { supportPopover } from './capabilities';

export class Scrim {
  private static _scrim: Scrim | undefined;
  static get scrim(): Scrim {
    if (!Scrim._scrim) Scrim._scrim = new Scrim();
    return Scrim._scrim;
  }
  static open(options: {
    root?: Node | null;
    child?: HTMLElement;
    onDismiss?: () => void;
  }): void {
    Scrim.scrim.open(options);
  }
  static close(): void {
    Scrim.scrim.close();
  }
  static get state(): 'closed' | 'opening' | 'open' | 'closing' {
    return Scrim.scrim.state;
  }
  static get element(): HTMLElement {
    return Scrim.scrim.element;
  }

  state: 'closed' | 'opening' | 'open' | 'closing';

  private readonly lightDismiss: boolean;
  private readonly translucent: boolean;
  private onDismiss?: () => void;

  private _element?: HTMLElement;

  private savedOverflow?: string;
  private savedMarginRight?: string;
  private savedMlkPaddingRight?: string;

  private savedActiveElement?: HTMLOrSVGElement | null;

  /**
   * - If `lightDismiss` is true, the scrim is closed if the
   * user clicks on the scrim. That's the behavior for menus, for example.
   * When you need a fully modal situation until the user has made an
   * explicit choice (validating cookie usage, for example), set
   * `lightDismiss` to fallse.
   */
  constructor(options?: { translucent?: boolean; lightDismiss?: boolean }) {
    this.lightDismiss = options?.lightDismiss ?? true;
    this.translucent = options?.translucent ?? false;

    this.state = 'closed';
  }

  get element(): HTMLElement {
    if (this._element) return this._element;

    const element = document.createElement('div');
    element.setAttribute('role', 'presentation');

    element.style.position = 'fixed';
    element.style.contain = 'content';
    element.style.top = '0';
    element.style.left = '0';
    element.style.right = '0';
    element.style.bottom = '0';
    element.style.zIndex = 'var(--scrim-zindex, 10099)'; // Bootstrap modals are at 10050 (see #1201)
    element.style.outline = 'none';
    if (this.translucent) {
      element.style.background = 'rgba(255, 255, 255, .2)';
      element.style['backdropFilter' as any] = 'contrast(40%)';
    } else element.style.background = 'transparent';

    // Show the scrim in the top layer, so that it covers the viewport even
    // if an ancestor of its root has a transform, filter, mask or clip-path
    if (supportPopover()) {
      element.popover = 'manual';
      // Override the user agent styles of [popover]
      element.style.margin = '0';
      element.style.padding = '0';
      element.style.border = 'none';
      element.style.width = 'auto';
      element.style.height = 'auto';
      element.style.overflow = 'visible';
      element.style.color = 'inherit';
    }

    this._element = element;
    return element;
  }

  open(options: {
    root?: Node | null;
    child?: HTMLElement;
    onDismiss?: () => void;
  }): void {
    if (this.state !== 'closed') return;
    this.state = 'opening';
    this.onDismiss = options?.onDismiss;

    // Remember the previously focused element. We'll restore it when we close.
    this.savedActiveElement = deepActiveElement();

    const { element } = this;

    (options?.root ?? document.body).appendChild(element);
    if (supportPopover()) element.showPopover();

    element.addEventListener('click', this);
    document.addEventListener('touchmove', this, false);
    document.addEventListener('scroll', this, false);

    // Prevent (some) scrolling
    // (touch scrolling will still happen)
    const scrollbarWidth =
      window.innerWidth - document.documentElement.clientWidth;
    this.savedMarginRight = document.body.style.marginRight;

    this.savedOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const marginRight = Number.parseFloat(
      getComputedStyle(document.body).marginRight
    );

    document.body.style.marginRight = `${marginRight + scrollbarWidth}px`;

    const mlkPlate = document.querySelector('.MLK__plate');
    if (mlkPlate instanceof HTMLElement) {
      this.savedMlkPaddingRight = mlkPlate.style.paddingRight;
      const mlkPaddingRight = Number.parseFloat(
        getComputedStyle(mlkPlate).paddingRight
      );
      mlkPlate.style.paddingRight = `${mlkPaddingRight + scrollbarWidth}px`;
    }

    if (options?.child) element.append(options.child);

    this.state = 'open';
  }

  close(): void {
    if (this.state !== 'open') {
      console.assert(this.element.parentElement !== null);
      return;
    }
    this.state = 'closing';

    if (typeof this.onDismiss === 'function') this.onDismiss();
    this.onDismiss = undefined;

    const { element } = this;
    element.removeEventListener('click', this);
    document.removeEventListener('touchmove', this, false);
    document.removeEventListener('scroll', this, false);

    element.remove();

    // Restore body state
    document.body.style.overflow = this.savedOverflow ?? '';
    document.body.style.marginRight = this.savedMarginRight ?? '';
    const mlkPlate = document.querySelector('.MLK__plate');
    if (mlkPlate instanceof HTMLElement)
      mlkPlate.style.paddingRight = this.savedMlkPaddingRight ?? '';

    // Restore the previously focused element
    // A blur handler may already have handed focus to an external control.
    const active = deepActiveElement();
    if (!active || active === document.body) this.savedActiveElement?.focus?.();

    // Remove all children
    element.innerHTML = '';
    this.state = 'closed';
  }

  handleEvent(ev: Event): void {
    if (this.lightDismiss) {
      if (ev.target === this._element && ev.type === 'click') {
        this.close();
        ev.preventDefault();
        ev.stopPropagation();
      } else if (
        ev.target === document &&
        (ev.type === 'touchmove' || ev.type === 'scroll')
      ) {
        // This is an attempt at scrolling on a touch-device
        this.close();
        ev.preventDefault();
        ev.stopPropagation();
      }
    }
  }
}
