import { Component, DestroyRef, OnDestroy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import { GLOBAL_BACK_LINK_STATE } from '@hmcts/opal-frontend-common/stores/global/constants';
import { describe, expect, it, vi } from 'vitest';
import { AbstractBackLinkBaseComponent } from './abstract-back-link-base.component';

@Component({ template: '' })
class TestPageComponent extends AbstractBackLinkBaseComponent {
  public registerPath(path: string | null): void {
    this.setBackLink(path);
  }

  public registerAction(onClick: (event: Event) => void): void {
    this.setBackLinkAction({ onClick });
  }
}

@Component({ template: '' })
class TestPageWithTeardownComponent extends TestPageComponent implements OnDestroy {
  public destroyed = false;
  public onTeardown?: () => void;

  public ngOnDestroy(): void {
    this.destroyed = true;
    this.onTeardown?.();
  }
}

describe('AbstractBackLinkBaseComponent', () => {
  it('runs the latest Back action and clears it when the page is destroyed', () => {
    const fixture = TestBed.createComponent(TestPageComponent);
    const store = TestBed.inject(GlobalStore);
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);

    const firstAction = vi.fn();
    const latestAction = vi.fn();
    fixture.componentInstance.registerAction(firstAction);
    fixture.componentInstance.registerAction(latestAction);
    const registration = store.pageBackLink();
    const event = new MouseEvent('click');
    registration?.onClick?.(event);
    expect(latestAction).toHaveBeenCalledExactlyOnceWith(event);
    expect(firstAction).not.toHaveBeenCalled();

    fixture.destroy();
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);
  });

  it('keeps the newer Back link when two pages register the same path', () => {
    const previous = TestBed.createComponent(TestPageComponent);
    const current = TestBed.createComponent(TestPageComponent);
    const withoutLink = TestBed.createComponent(TestPageComponent);
    const store = TestBed.inject(GlobalStore);
    const path = '/previous';
    previous.componentInstance.registerPath(path);
    current.componentInstance.registerPath(path);
    previous.destroy();
    withoutLink.destroy();
    expect(store.pageBackLink().path).toBe(path);

    current.destroy();
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);
  });

  it.each([
    { kind: 'path', register: (page: TestPageComponent) => page.registerPath('/late') },
    { kind: 'action', register: (page: TestPageComponent) => page.registerAction(vi.fn()) },
  ])('keeps the active Back link when a destroyed page attempts to register a $kind', ({ register }) => {
    const previous = TestBed.createComponent(TestPageComponent);
    const current = TestBed.createComponent(TestPageComponent);
    const store = TestBed.inject(GlobalStore);

    previous.destroy();
    current.componentInstance.registerPath('/current');
    const registration = store.pageBackLink();
    expect(registration?.path).toBe('/current');

    expect(() => register(previous.componentInstance)).not.toThrow();
    expect(store.pageBackLink()).toBe(registration);

    current.destroy();
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);
  });

  it.each([
    { availability: 'with', legacy: false },
    { availability: 'without', legacy: true },
  ])('keeps the active Back link during another page’s teardown $availability DestroyRef.destroyed', ({ legacy }) => {
    const previous = TestBed.createComponent(TestPageWithTeardownComponent);
    const current = TestBed.createComponent(TestPageComponent);
    const store = TestBed.inject(GlobalStore);
    const previousPage = previous.componentInstance;
    previousPage.onTeardown = () => {
      previousPage.registerPath('/late');
      previousPage.registerAction(vi.fn());
    };
    previous.detectChanges();

    const destroyRef = previous.debugElement.injector.get(DestroyRef);
    const destroyRefPrototype: object = Object.getPrototypeOf(destroyRef);
    const destroyedDescriptor = legacy ? Object.getOwnPropertyDescriptor(destroyRefPrototype, 'destroyed') : undefined;
    if (destroyedDescriptor) {
      Reflect.deleteProperty(destroyRefPrototype, 'destroyed');
    }

    try {
      if (legacy) {
        expect(destroyRef).not.toHaveProperty('destroyed');
      }
      current.componentInstance.registerPath('/current');
      const registration = store.pageBackLink();
      expect(registration?.path).toBe('/current');

      previous.destroy();

      expect(previousPage.destroyed).toBe(true);
      expect(store.pageBackLink()).toBe(registration);
      current.destroy();
      expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);
    } finally {
      if (destroyedDescriptor) {
        Object.defineProperty(destroyRefPrototype, 'destroyed', destroyedDescriptor);
      }
    }
  });

  it('clears only the calling page’s Back link when passed null', () => {
    const first = TestBed.createComponent(TestPageComponent).componentInstance;
    const second = TestBed.createComponent(TestPageComponent).componentInstance;
    const store = TestBed.inject(GlobalStore);

    first.registerPath(null);
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);

    first.registerPath('/previous');
    second.registerPath('/previous');
    first.registerPath(null);
    expect(store.pageBackLink().path).toBe('/previous');

    second.registerPath(null);
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);
    second.registerPath('/after-clear');
    expect(store.pageBackLink().path).toBe('/after-clear');
  });

  it('clears the Back link when a page with its own ngOnDestroy is destroyed', () => {
    const fixture = TestBed.createComponent(TestPageWithTeardownComponent);
    const store = TestBed.inject(GlobalStore);
    fixture.componentInstance.registerPath('/previous');
    fixture.detectChanges();
    expect(store.pageBackLink().path).toBe('/previous');

    fixture.destroy();

    expect(fixture.componentInstance.destroyed).toBe(true);
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);
  });
});
