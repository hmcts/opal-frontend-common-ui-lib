import { DOCUMENT } from '@angular/common';
import { CSP_NONCE, Directive, ElementRef, Injectable, Input, OnChanges, OnDestroy, inject } from '@angular/core';

type Dimension = 'height' | 'max-height';
type OwnedRule = { element: HTMLStyleElement; users: number };

const DIMENSION_RULES = Symbol.for('@hmcts/opal-frontend-common/directives/nonced-dimension');
type StylesheetRoot = HTMLHeadElement & { [DIMENSION_RULES]?: Map<string, OwnedRule> };

@Injectable({ providedIn: 'root' })
class DimensionStyles {
  private readonly document = inject(DOCUMENT);
  private readonly nonce = inject(CSP_NONCE);
  private readonly root: StylesheetRoot = this.document.head;
  // Separately bootstrapped apps share these counts. The server's registry is omitted from serialized HTML.
  private readonly ownedRules = (this.root[DIMENSION_RULES] ??= new Map<string, OwnedRule>());

  public acquire(property: Dimension, value: string): string {
    const key = `${property}:${encodeURIComponent(value)}`;
    const existing = this.ownedRules.get(key);
    if (existing) {
      existing.users++;
      return key;
    }

    // Panes awaiting hydration may still use this server stylesheet. Leave it in place for the life of the document.
    if (this.root.querySelector(`style[data-opal-dimension-sheet="${key}"]`)) {
      return key;
    }

    const element = this.document.createElement('style');
    element.setAttribute('data-opal-dimension-sheet', key);
    if (this.nonce) {
      element.setAttribute('nonce', this.nonce);
    }
    element.textContent = `[data-opal-dimension="${key}"] { ${property}: ${value}; }`;
    this.root.appendChild(element);
    this.ownedRules.set(key, { element, users: 1 });
    return key;
  }

  public release(key: string): void {
    const rule = this.ownedRules.get(key);
    if (rule && --rule.users === 0) {
      rule.element.remove();
      this.ownedRules.delete(key);
    }
  }
}

/** Keeps configurable dimensions available before hydration without inline style attributes. */
@Directive({ selector: '[opalLibDimension]' })
export class NoncedDimensionDirective implements OnChanges, OnDestroy {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly styles = inject(DimensionStyles);
  private ruleKey?: string;

  @Input({ required: true }) public opalLibDimension!: Dimension;
  @Input({ required: true }) public opalLibDimensionValue: string = '';

  private removeRule(): void {
    if (this.ruleKey) {
      this.styles.release(this.ruleKey);
      this.ruleKey = undefined;
    }
    this.element.removeAttribute('data-opal-dimension');
  }

  public ngOnChanges(): void {
    this.removeRule();
    const value = this.opalLibDimensionValue?.trim();
    // These characters can terminate a CSS declaration, rule or HTML style element.
    if (!value || /[;{}<>]/.test(value) || !['height', 'max-height'].includes(this.opalLibDimension)) {
      return;
    }

    this.ruleKey = this.styles.acquire(this.opalLibDimension, value);
    this.element.setAttribute('data-opal-dimension', this.ruleKey);
  }

  public ngOnDestroy(): void {
    this.removeRule();
  }
}
