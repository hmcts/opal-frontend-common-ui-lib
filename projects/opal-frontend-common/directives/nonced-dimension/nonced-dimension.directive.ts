import { DOCUMENT } from '@angular/common';
import {
  afterEveryRender,
  CSP_NONCE,
  Directive,
  DoCheck,
  ElementRef,
  Injectable,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  inject,
} from '@angular/core';

type Dimension = 'height' | 'max-height';
type OwnedRule = { element: HTMLStyleElement; users: number };
type RuleReference = { key: string; registryKey: string; root: StylesheetRoot; ownedRules: Map<string, OwnedRule> };

const DIMENSION_RULES = Symbol.for('@hmcts/opal-frontend-common/directives/nonced-dimension');
type StylesheetRoot = (HTMLHeadElement | ShadowRoot) & { [DIMENSION_RULES]?: Map<string, OwnedRule> };
type RootObserver = { callbacks: Set<() => void>; disconnect: () => void };

@Injectable({ providedIn: 'root' })
class DimensionStyles {
  private readonly document = inject(DOCUMENT);
  private readonly nonce = inject(CSP_NONCE) ?? '';
  private readonly zone = inject(NgZone);
  private readonly rootObservers = new Map<Node, RootObserver>();

  private watchDetachedInsertion(domRoot: Node, view: Window, notify: () => void): (() => void) | undefined {
    if (domRoot.nodeType !== domRoot.ELEMENT_NODE || !view.requestAnimationFrame) {
      return;
    }

    // An observer on a detached element cannot see the element gain a parent.
    const checkParent = () => {
      if (domRoot.parentNode) {
        notify();
      } else {
        frame = view.requestAnimationFrame(checkParent);
      }
    };
    let frame = view.requestAnimationFrame(checkParent);
    return () => view.cancelAnimationFrame(frame);
  }

  public getDomRoot(pane: HTMLElement): Node {
    return pane.getRootNode?.() ?? this.document;
  }

  public getStylesheetRoot(domRoot: Node): StylesheetRoot {
    return domRoot.nodeType === domRoot.DOCUMENT_FRAGMENT_NODE && 'host' in domRoot
      ? (domRoot as ShadowRoot)
      : this.document.head;
  }

  public watchDomRoot(domRoot: Node, check: () => void): (() => void) | undefined {
    const view = this.document.defaultView;
    if (!view?.MutationObserver) {
      return;
    }

    // A detached fragment is a DOM root even while the rule lives in the document stylesheet.
    let watcher = this.rootObservers.get(domRoot);
    if (!watcher) {
      watcher = this.zone.runOutsideAngular(() => {
        const callbacks = new Set<() => void>();
        const notify = () => {
          for (const callback of [...callbacks]) {
            callback();
          }
        };
        const observer = new view.MutationObserver((mutations) => {
          if (mutations.some((mutation) => mutation.removedNodes.length > 0)) {
            notify();
          }
        });
        observer.observe(domRoot, { childList: true, subtree: true });
        const stopWatchingInsertion = this.watchDetachedInsertion(domRoot, view, notify);

        return {
          callbacks,
          disconnect: () => {
            observer.disconnect();
            stopWatchingInsertion?.();
          },
        };
      });
      this.rootObservers.set(domRoot, watcher);
    }

    const { callbacks, disconnect } = watcher;
    callbacks.add(check);
    return () => {
      callbacks.delete(check);
      if (callbacks.size === 0) {
        disconnect();
        this.rootObservers.delete(domRoot);
      }
    };
  }

  public acquire(root: StylesheetRoot, property: Dimension, value: string): RuleReference {
    // Separately bootstrapped apps share counts in the same root without serializing them into server HTML.
    const ownedRules = (root[DIMENSION_RULES] ??= new Map<string, OwnedRule>());
    const key = `${property}:${encodeURIComponent(value)}`;
    const registryKey = JSON.stringify([key, this.nonce]);
    const reference = { key, registryKey, root, ownedRules };
    const existing = ownedRules.get(registryKey);
    if (existing) {
      existing.users++;
      return reference;
    }

    // Leave matching server stylesheets in place for panes awaiting hydration. Browsers can hide the nonce attribute.
    const sheets = root.querySelectorAll<HTMLStyleElement>(`style[data-opal-dimension-sheet="${key}"]`);
    if (Array.from(sheets).some((sheet) => (sheet.nonce || sheet.getAttribute('nonce') || '') === this.nonce)) {
      return reference;
    }

    const element = this.document.createElement('style');
    element.setAttribute('data-opal-dimension-sheet', key);
    if (this.nonce) {
      element.setAttribute('nonce', this.nonce);
    }
    element.textContent = `[data-opal-dimension="${key}"] { ${property}: ${value}; }`;
    root.appendChild(element);
    ownedRules.set(registryKey, { element, users: 1 });
    return reference;
  }

  public release({ registryKey, ownedRules }: RuleReference): void {
    const rule = ownedRules.get(registryKey);
    if (rule && --rule.users === 0) {
      rule.element.remove();
      ownedRules.delete(registryKey);
    }
  }
}

/** Keeps configurable dimensions available before hydration without inline style attributes. */
@Directive({ selector: '[opalLibDimension]' })
export class NoncedDimensionDirective implements OnChanges, DoCheck, OnDestroy {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly styles = inject(DimensionStyles);
  private rule?: RuleReference;
  private observedDomRoot?: Node;
  private stopWatchingDomRoot?: () => void;

  @Input({ required: true }) public opalLibDimension!: Dimension;
  @Input({ required: true }) public opalLibDimensionValue: string = '';

  constructor() {
    // An application render can skip this directive when its view is clean and OnPush.
    afterEveryRender(() => this.rebindRule());
  }

  private removeRule(): void {
    if (this.rule) {
      this.styles.release(this.rule);
      this.rule = undefined;
    }
    this.element.removeAttribute('data-opal-dimension');
  }

  private observeDomRoot(domRoot: Node | undefined): void {
    if (domRoot === this.observedDomRoot) {
      return;
    }

    this.stopWatchingDomRoot?.();
    this.observedDomRoot = domRoot;
    this.stopWatchingDomRoot = domRoot && this.styles.watchDomRoot(domRoot, () => this.rebindRule());
  }

  private updateRule(domRoot: Node, stylesheetRoot: StylesheetRoot): void {
    this.removeRule();
    const value = this.opalLibDimensionValue?.trim();
    // These characters can terminate a CSS declaration, rule or HTML style element.
    if (!value || /[;{}<>]/.test(value) || !['height', 'max-height'].includes(this.opalLibDimension)) {
      this.observeDomRoot(undefined);
      return;
    }

    this.rule = this.styles.acquire(stylesheetRoot, this.opalLibDimension, value);
    this.element.setAttribute('data-opal-dimension', this.rule.key);
    this.observeDomRoot(domRoot);
  }

  private rebindRule(): void {
    if (!this.rule) {
      return;
    }

    const domRoot = this.styles.getDomRoot(this.element);
    const stylesheetRoot = this.styles.getStylesheetRoot(domRoot);
    if (stylesheetRoot !== this.rule.root) {
      this.updateRule(domRoot, stylesheetRoot);
    } else {
      this.observeDomRoot(domRoot);
    }
  }

  public ngOnChanges(): void {
    const domRoot = this.styles.getDomRoot(this.element);
    this.updateRule(domRoot, this.styles.getStylesheetRoot(domRoot));
  }

  public ngDoCheck(): void {
    this.rebindRule();
  }

  public ngOnDestroy(): void {
    this.observeDomRoot(undefined);
    this.removeRule();
  }
}
