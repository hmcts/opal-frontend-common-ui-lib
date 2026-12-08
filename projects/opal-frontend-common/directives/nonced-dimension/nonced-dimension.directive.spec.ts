import { Component, CSP_NONCE, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NoncedDimensionDirective } from './nonced-dimension.directive';

@Component({
  imports: [NoncedDimensionDirective],
  template: `
    <div id="first" opalLibDimension="height" [opalLibDimensionValue]="height()">First</div>
    @if (showSecond) {
      <div id="second" opalLibDimension="height" [opalLibDimensionValue]="secondHeight">Second</div>
    }
  `,
})
class TestHost {
  height = signal('300px');
  secondHeight = '300px';
  showSecond = false;
}

describe('NoncedDimensionDirective', () => {
  let fixture: ComponentFixture<TestHost>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [{ provide: CSP_NONCE, useValue: 'test-response-nonce' }],
    }).compileComponents();
    fixture = TestBed.createComponent(TestHost);
  });

  it('applies the dimension through a nonced stylesheet without a style attribute', () => {
    fixture.detectChanges();
    const element = fixture.nativeElement.querySelector('#first') as HTMLElement;
    const stylesheet = document.head.querySelector('style[data-opal-dimension-sheet]');
    expect(element.hasAttribute('style')).toBe(false);
    expect(getComputedStyle(element).height).toBe('300px');
    expect(stylesheet?.getAttribute('nonce')).toBe('test-response-nonce');
  });

  it('shares rules and preserves other instances when a dimension changes or is cleared', () => {
    fixture.componentInstance.showSecond = true;
    fixture.detectChanges();
    expect(document.head.querySelectorAll('style[data-opal-dimension-sheet]')).toHaveLength(1);

    fixture.componentInstance.height.set('450px');
    fixture.detectChanges();
    expect(getComputedStyle(fixture.nativeElement.querySelector('#first')).height).toBe('450px');
    expect(getComputedStyle(fixture.nativeElement.querySelector('#second')).height).toBe('300px');

    fixture.componentInstance.height.set('');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#first').hasAttribute('data-opal-dimension')).toBe(false);
    expect(document.head.querySelectorAll('style[data-opal-dimension-sheet]')).toHaveLength(1);
  });

  it('reuses a server-rendered stylesheet and releases it when the component is destroyed', () => {
    const stylesheet = document.createElement('style');
    stylesheet.setAttribute('data-opal-dimension-sheet', 'height:300px');
    stylesheet.setAttribute('nonce', 'test-response-nonce');
    stylesheet.textContent = '[data-opal-dimension="height:300px"] { height: 300px; }';
    document.head.appendChild(stylesheet);

    fixture.detectChanges();
    expect(document.head.querySelectorAll('style[data-opal-dimension-sheet]')).toHaveLength(1);
    expect(stylesheet.isConnected).toBe(true);
    fixture.destroy();
    expect(stylesheet.isConnected).toBe(false);
  });

  it.each(['1px; color: red', '1px } body { display: none', '</style><style>body{}'])(
    'rejects a value that can escape the dimension declaration: %s',
    (value) => {
      fixture.componentInstance.height.set(value);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#first').hasAttribute('data-opal-dimension')).toBe(false);
      expect(document.head.querySelector('style[data-opal-dimension-sheet]')).toBeNull();
    },
  );
});

describe('NoncedDimensionDirective server DOM compatibility', () => {
  it.each([null, 'test-response-nonce'])(
    'renders and cleans up without dataset when the nonce is %s',
    async (nonce) => {
      await TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [{ provide: CSP_NONCE, useValue: nonce }],
      }).compileComponents();
      const fixture = TestBed.createComponent(TestHost);
      // Angular's server DOM supports attributes but does not provide HTMLElement.dataset.
      const dataset = vi
        .spyOn(HTMLElement.prototype, 'dataset', 'get')
        .mockReturnValue(undefined as unknown as DOMStringMap);

      try {
        fixture.detectChanges();

        const element = fixture.nativeElement.querySelector('#first') as HTMLElement;
        const stylesheet = document.head.querySelector('style[data-opal-dimension-sheet="height:300px"]');
        expect(element.getAttribute('data-opal-dimension')).toBe('height:300px');
        expect(element.hasAttribute('style')).toBe(false);
        expect(stylesheet?.textContent).toBe('[data-opal-dimension="height:300px"] { height: 300px; }');
        expect(stylesheet?.getAttribute('nonce')).toBe(nonce);

        fixture.destroy();

        expect(element.hasAttribute('data-opal-dimension')).toBe(false);
        expect(document.head.querySelector('style[data-opal-dimension-sheet]')).toBeNull();
      } finally {
        dataset.mockRestore();
      }
    },
  );
});
