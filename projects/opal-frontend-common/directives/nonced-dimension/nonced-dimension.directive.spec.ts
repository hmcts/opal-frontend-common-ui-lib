import {
  ChangeDetectionStrategy,
  Component,
  createComponent,
  CSP_NONCE,
  EnvironmentInjector,
  provideZoneChangeDetection,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createApplication } from '@angular/platform-browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NoncedDimensionDirective } from './nonced-dimension.directive';

@Component({
  selector: 'opal-lib-test-dimension-host',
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

@Component({
  selector: 'opal-lib-on-push-test-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NoncedDimensionDirective],
  template: '<div opalLibDimension="height" opalLibDimensionValue="300px">{{ renderLabel() }}</div>',
})
class OnPushTestHost {
  checked = 0;

  renderLabel(): string {
    this.checked++;
    return 'Pane';
  }
}

@Component({
  imports: [OnPushTestHost],
  template: `<opal-lib-on-push-test-host />{{ status() }}`,
})
class OnPushMoveTestApplication {
  readonly pane = viewChild.required(OnPushTestHost);
  readonly status = signal('');
}

@Component({
  selector: 'opal-lib-test-shadow-dimension-host',
  encapsulation: ViewEncapsulation.ShadowDom,
  imports: [TestHost],
  template: '<opal-lib-test-dimension-host />',
})
class ShadowTestHost {}

@Component({
  imports: [TestHost, ShadowTestHost],
  template: `
    @if (showDocumentPane()) {
      <opal-lib-test-dimension-host />
    }
    @if (showFirstShadowPane()) {
      <opal-lib-test-shadow-dimension-host id="first-shadow" />
    }
    <opal-lib-test-shadow-dimension-host id="second-shadow" />
  `,
})
class StylesheetRootsTestHost {
  showDocumentPane = signal(true);
  showFirstShadowPane = signal(true);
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

  it('uses the document stylesheet for a pane prepared in a document fragment', () => {
    const fragment = document.createDocumentFragment();
    fragment.appendChild(fixture.nativeElement);
    fixture.detectChanges();

    const sheetSelector = 'style[data-opal-dimension-sheet="height:300px"]';
    expect(fragment.querySelector(sheetSelector)).toBeNull();
    expect(document.head.querySelectorAll(sheetSelector)).toHaveLength(1);

    document.body.appendChild(fragment);
    expect(getComputedStyle(fixture.nativeElement.querySelector('#first')).height).toBe('300px');
  });

  it('moves a rendered pane’s rule into a shadow root after insertion', () => {
    const component = createComponent(TestHost, { environmentInjector: TestBed.inject(EnvironmentInjector) });
    const host = document.body.appendChild(document.createElement('div'));
    const shadow = host.attachShadow({ mode: 'open' });
    const sheetSelector = 'style[data-opal-dimension-sheet="height:300px"]';

    try {
      component.changeDetectorRef.detectChanges();
      expect(document.head.querySelectorAll(sheetSelector)).toHaveLength(1);

      shadow.appendChild(component.location.nativeElement);
      component.changeDetectorRef.detectChanges();

      const pane = shadow.querySelector('#first')!;
      expect(getComputedStyle(pane).height).toBe('300px');
      expect(shadow.querySelector<HTMLStyleElement>(sheetSelector)?.nonce).toBe('test-response-nonce');
      expect(document.head.querySelector(sheetSelector)).toBeNull();
    } finally {
      component.destroy();
      host.remove();
    }

    expect(shadow.querySelector(sheetSelector)).toBeNull();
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

  it('ignores DOM additions and rebinds both panes when their host moves', async ({ onTestFinished }) => {
    const shadowHost = document.body.appendChild(document.createElement('div'));
    const shadowRoot = shadowHost.attachShadow({ mode: 'open' });
    const sibling = document.createElement('div');
    onTestFinished(() => {
      sibling.remove();
      shadowHost.remove();
    });

    fixture.componentInstance.showSecond = true;
    fixture.detectChanges();
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;
    const panes = host.querySelectorAll('[data-opal-dimension]');
    const rootLookup = vi.spyOn(panes[0], 'getRootNode');
    onTestFinished(() => {
      rootLookup.mockRestore();
    });

    document.body.appendChild(sibling);
    await Promise.resolve(); // Let the mutation observer process the addition.

    expect(rootLookup).not.toHaveBeenCalled();

    shadowRoot.appendChild(host);
    await Promise.resolve();

    const sheetSelector = 'style[data-opal-dimension-sheet="height:300px"]';
    expect(shadowRoot.querySelectorAll(sheetSelector)).toHaveLength(1);
    expect(document.head.querySelector(sheetSelector)).toBeNull();
    expect(getComputedStyle(panes[0]).height).toBe('300px');
    expect(getComputedStyle(panes[1]).height).toBe('300px');
  });

  it('preserves a shared server-rendered stylesheet for a pane awaiting hydration', () => {
    const stylesheet = document.createElement('style');
    stylesheet.setAttribute('data-opal-dimension-sheet', 'height:300px');
    stylesheet.setAttribute('nonce', 'test-response-nonce');
    // Some server DOM implementations expose the nonce only as an attribute.
    Object.defineProperty(stylesheet, 'nonce', { value: undefined });
    stylesheet.textContent = '[data-opal-dimension="height:300px"] { height: 300px; }';
    const deferredPane = document.createElement('div');
    deferredPane.setAttribute('data-opal-dimension', 'height:300px');
    document.head.appendChild(stylesheet);
    document.body.appendChild(deferredPane);

    try {
      fixture.detectChanges();
      expect(document.head.querySelectorAll('style[data-opal-dimension-sheet]')).toHaveLength(1);
      expect(getComputedStyle(deferredPane).height).toBe('300px');

      fixture.componentInstance.height.set('450px');
      fixture.detectChanges();
      expect(getComputedStyle(fixture.nativeElement.querySelector('#first')).height).toBe('450px');
      expect(stylesheet.isConnected).toBe(true);
      expect(getComputedStyle(deferredPane).height).toBe('300px');

      fixture.componentInstance.height.set('300px');
      fixture.detectChanges();
      fixture.destroy();
      expect(getComputedStyle(deferredPane).height).toBe('300px');
      expect(document.head.querySelectorAll('style[data-opal-dimension-sheet]')).toHaveLength(1);
      expect(document.head.querySelector('style[data-opal-dimension-sheet]')).toBe(stylesheet);
    } finally {
      deferredPane.remove();
      stylesheet.remove();
    }
  });

  it('creates a compatible rule when a server stylesheet has a different nonce', () => {
    const serverSheet = document.createElement('style');
    serverSheet.setAttribute('data-opal-dimension-sheet', 'height:300px');
    serverSheet.setAttribute('nonce', 'other-response-nonce');
    serverSheet.textContent = '[data-opal-dimension="height:300px"] { height: 300px; }';
    document.head.appendChild(serverSheet);

    try {
      fixture.detectChanges();
      const sheetSelector = 'style[data-opal-dimension-sheet="height:300px"]';
      const sheets = [...document.head.querySelectorAll<HTMLStyleElement>(sheetSelector)];
      expect(sheets.map((sheet) => sheet.nonce)).toEqual(['other-response-nonce', 'test-response-nonce']);

      fixture.destroy();
      expect([...document.head.querySelectorAll(sheetSelector)]).toEqual([serverSheet]);
    } finally {
      serverSheet.remove();
    }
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

it('applies and releases matching dimensions independently in each shadow root and the document', async () => {
  await TestBed.configureTestingModule({
    imports: [StylesheetRootsTestHost],
    providers: [{ provide: CSP_NONCE, useValue: 'test-response-nonce' }],
  }).compileComponents();
  const fixture = TestBed.createComponent(StylesheetRootsTestHost);
  fixture.detectChanges();

  const firstRoot = fixture.nativeElement.querySelector('#first-shadow').shadowRoot as ShadowRoot;
  const secondRoot = fixture.nativeElement.querySelector('#second-shadow').shadowRoot as ShadowRoot;
  const firstPane = firstRoot.querySelector('#first')!;
  const secondPane = secondRoot.querySelector('#first')!;
  const sheetSelector = 'style[data-opal-dimension-sheet="height:300px"]';

  expect(getComputedStyle(firstPane).height).toBe('300px');
  expect(getComputedStyle(secondPane).height).toBe('300px');
  expect(firstRoot.querySelector(sheetSelector)?.getAttribute('nonce')).toBe('test-response-nonce');
  expect(firstPane.hasAttribute('style')).toBe(false);

  fixture.componentInstance.showFirstShadowPane.set(false);
  fixture.detectChanges();

  expect(firstRoot.querySelector(sheetSelector)).toBeNull();
  expect(document.head.querySelectorAll(sheetSelector)).toHaveLength(1);
  expect(getComputedStyle(secondPane).height).toBe('300px');

  fixture.componentInstance.showDocumentPane.set(false);
  fixture.detectChanges();

  expect(document.head.querySelector(sheetSelector)).toBeNull();
  expect(getComputedStyle(secondPane).height).toBe('300px');

  fixture.destroy();

  expect(secondRoot.querySelector(sheetSelector)).toBeNull();
});

it.each([
  { mode: 'zoneless', providers: [] },
  { mode: 'zone-based', providers: [provideZoneChangeDetection()] },
])(
  'rebinds a moved pane during a $mode ApplicationRef.tick() when its OnPush view is skipped',
  async ({ providers }) => {
    const app = await createApplication({
      providers: [...providers, { provide: CSP_NONCE, useValue: 'test-response-nonce' }],
    });
    const host = document.body.appendChild(document.createElement('div'));
    const shadowHost = document.body.appendChild(document.createElement('div'));
    const shadow = shadowHost.attachShadow({ mode: 'open' });
    const sheetSelector = 'style[data-opal-dimension-sheet="height:300px"]';

    try {
      const component = app.bootstrap(OnPushMoveTestApplication, host);
      const paneHost = host.querySelector('opal-lib-on-push-test-host')!;
      const pane = paneHost.querySelector('[data-opal-dimension]')!;
      const checks = component.instance.pane().checked;
      expect(checks).toBeGreaterThan(0);
      expect(getComputedStyle(pane).height).toBe('300px');

      shadow.appendChild(paneHost);
      component.instance.status.set('Updated');
      app.tick();

      expect(host.textContent).toBe('Updated');
      expect(component.instance.pane().checked).toBe(checks);
      expect(shadow.querySelector<HTMLStyleElement>(sheetSelector)?.nonce).toBe('test-response-nonce');
      expect(getComputedStyle(pane).height).toBe('300px');
      expect(document.head.querySelector(sheetSelector)).toBeNull();
    } finally {
      app.destroy();
      host.remove();
      shadowHost.remove();
    }

    expect(shadow.querySelector(sheetSelector)).toBeNull();
  },
);

it.each([
  { move: 'directly', source: 'document' },
  { move: 'through a detached fragment', source: 'fragment' },
  { move: 'from a standalone detached element', source: 'element' },
])(
  'rebinds a pane moved $move in an idle zoneless application with a plain ApplicationRef.tick()',
  async ({ source }) => {
    const app = await createApplication({ providers: [{ provide: CSP_NONCE, useValue: 'test-response-nonce' }] });
    const host = document.body.appendChild(document.createElement('div'));
    const shadowHost = document.body.appendChild(document.createElement('div'));
    const shadow = shadowHost.attachShadow({ mode: 'closed' });
    const sheetSelector = 'style[data-opal-dimension-sheet="height:300px"]';
    const nextFrame = () =>
      new Promise<void>((resolve) => document.defaultView!.requestAnimationFrame(() => resolve()));
    const waitForRemoval = (parent: Node) =>
      new Promise<void>((resolve) => {
        const observer = new MutationObserver((mutations) => {
          if (mutations.some(({ removedNodes }) => Array.from(removedNodes).includes(host))) {
            observer.disconnect();
            resolve();
          }
        });
        observer.observe(parent, { childList: true });
      });

    try {
      const component = app.bootstrap(OnPushTestHost, host);
      await app.whenStable();
      const pane = host.querySelector('[data-opal-dimension]')!;
      const checks = component.instance.checked;
      expect(checks).toBeGreaterThan(0);
      expect(getComputedStyle(pane).height).toBe('300px');

      const fragment = source === 'fragment' ? document.createDocumentFragment() : undefined;
      if (source !== 'document') {
        const removedFromDocument = waitForRemoval(document.body);
        const documentSheet = document.head.querySelector(sheetSelector);
        if (fragment) {
          fragment.appendChild(host);
        } else {
          host.remove();
        }
        await removedFromDocument;
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (source === 'element') {
          await nextFrame();
        }

        const detachedRoot = fragment ?? host;
        expect(pane.getRootNode()).toBe(detachedRoot);
        expect(detachedRoot.querySelector(sheetSelector)).toBeNull();
        expect(document.head.querySelector(sheetSelector)).toBe(documentSheet);
        expect(component.instance.checked).toBe(checks);
      }

      const moveNotification = source === 'element' ? nextFrame() : waitForRemoval(fragment ?? document.body);
      shadow.appendChild(fragment ?? host);
      app.tick();
      await moveNotification;

      expect(component.instance.checked).toBe(checks);
      expect(shadow.querySelector<HTMLStyleElement>(sheetSelector)?.nonce).toBe('test-response-nonce');
      expect(getComputedStyle(pane).height).toBe('300px');
      expect(document.head.querySelector(sheetSelector)).toBeNull();

      const removedFromShadow = waitForRemoval(shadow);
      document.body.appendChild(host);
      await removedFromShadow;

      expect(component.instance.checked).toBe(checks);
      expect(shadow.querySelector(sheetSelector)).toBeNull();
      expect(document.head.querySelector<HTMLStyleElement>(sheetSelector)?.nonce).toBe('test-response-nonce');
    } finally {
      app.destroy();
      host.remove();
      shadowHost.remove();
    }

    expect(document.head.querySelector(sheetSelector)).toBeNull();
  },
);

it('keeps a client stylesheet until the last Angular application releases it', async ({ onTestFinished }) => {
  const config = { providers: [{ provide: CSP_NONCE, useValue: 'test-response-nonce' }] };
  const firstApp = await createApplication(config);
  onTestFinished(() => firstApp.destroy());
  const secondApp = await createApplication(config);
  onTestFinished(() => secondApp.destroy());
  const firstHost = document.body.appendChild(document.createElement('div'));
  const secondHost = document.body.appendChild(document.createElement('div'));
  onTestFinished(() => {
    firstHost.remove();
    secondHost.remove();
  });

  const firstPane = firstApp.bootstrap(TestHost, firstHost);
  const secondPane = secondApp.bootstrap(TestHost, secondHost);
  const secondElement = secondHost.querySelector('#first')!;
  const sheetSelector = 'style[data-opal-dimension-sheet="height:300px"]';

  expect(document.head.querySelectorAll(sheetSelector)).toHaveLength(1);

  firstPane.destroy();
  expect(getComputedStyle(secondElement).height).toBe('300px');

  secondPane.destroy();
  expect(document.head.querySelector(sheetSelector)).toBeNull();
});

it('creates a nonced stylesheet when a nonce-less application already uses the same dimension', async ({
  onTestFinished,
}) => {
  const firstApp = await createApplication({ providers: [{ provide: CSP_NONCE, useValue: null }] });
  onTestFinished(() => firstApp.destroy());
  const secondApp = await createApplication({ providers: [{ provide: CSP_NONCE, useValue: 'test-response-nonce' }] });
  onTestFinished(() => secondApp.destroy());
  const firstHost = document.body.appendChild(document.createElement('div'));
  const secondHost = document.body.appendChild(document.createElement('div'));
  onTestFinished(() => {
    firstHost.remove();
    secondHost.remove();
  });

  const sheetSelector = 'style[data-opal-dimension-sheet="height:300px"]';
  const firstPane = firstApp.bootstrap(TestHost, firstHost);
  const nonceLessSheet = document.head.querySelector<HTMLStyleElement>(sheetSelector)!;
  expect(nonceLessSheet.nonce).toBe('');

  const secondPane = secondApp.bootstrap(TestHost, secondHost);
  const sheets = [...document.head.querySelectorAll<HTMLStyleElement>(sheetSelector)];
  expect(sheets.map((sheet) => sheet.nonce)).toEqual(['', 'test-response-nonce']);

  firstPane.destroy();
  expect(nonceLessSheet.isConnected).toBe(false);
  expect(document.head.querySelector(sheetSelector)).toBe(sheets[1]);
  expect(getComputedStyle(secondHost.querySelector('#first')!).height).toBe('300px');

  secondPane.destroy();
  expect(document.head.querySelector(sheetSelector)).toBeNull();
});

describe('NoncedDimensionDirective server DOM compatibility', () => {
  it.each([null, 'test-response-nonce'])(
    'renders and cleans up with the server DOM when the nonce is %s',
    async (nonce) => {
      await TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [{ provide: CSP_NONCE, useValue: nonce }],
      }).compileComponents();
      const fixture = TestBed.createComponent(TestHost);
      // The server DOM can lack a browser window, getRootNode and dataset.
      const defaultView = vi.spyOn(document, 'defaultView', 'get').mockReturnValue(null);
      const rootMethod = Object.getOwnPropertyDescriptor(Node.prototype, 'getRootNode')!;
      Object.defineProperty(Node.prototype, 'getRootNode', { ...rootMethod, value: undefined });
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
        Object.defineProperty(Node.prototype, 'getRootNode', rootMethod);
        defaultView.mockRestore();
      }
    },
  );
});
