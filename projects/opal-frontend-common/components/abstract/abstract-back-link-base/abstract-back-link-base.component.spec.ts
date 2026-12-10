import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import { describe, expect, it, vi } from 'vitest';
import { AbstractBackLinkBaseComponent } from './abstract-back-link-base.component';

@Component({ template: '' })
class TestPageComponent extends AbstractBackLinkBaseComponent {
  public register(onClick: (event: Event) => void): void {
    this.setBackLink({ onClick });
  }
}

describe('AbstractBackLinkBaseComponent', () => {
  it('only shows a registration after opting in and clears the current registration on destruction', () => {
    const fixture = TestBed.createComponent(TestPageComponent);
    const store = TestBed.inject(GlobalStore);
    expect(store.pageBackLink()).toBeNull();

    const firstAction = vi.fn();
    const latestAction = vi.fn();
    fixture.componentInstance.register(firstAction);
    fixture.componentInstance.register(latestAction);
    const event = new MouseEvent('click');
    store.pageBackLink()?.onClick?.(event);
    expect(latestAction).toHaveBeenCalledExactlyOnceWith(event);
    expect(firstAction).not.toHaveBeenCalled();

    fixture.destroy();
    expect(store.pageBackLink()).toBeNull();
  });

  it('does not clear a newer page registration when another page is destroyed', () => {
    const previous = TestBed.createComponent(TestPageComponent);
    const current = TestBed.createComponent(TestPageComponent);
    const withoutLink = TestBed.createComponent(TestPageComponent);
    const store = TestBed.inject(GlobalStore);
    const sharedAction = vi.fn();
    previous.componentInstance.register(sharedAction);
    const previousLink = store.pageBackLink();
    current.componentInstance.register(sharedAction);
    const currentLink = store.pageBackLink();

    expect(currentLink).not.toBe(previousLink);
    previous.destroy();
    withoutLink.destroy();
    expect(store.pageBackLink()).toBe(currentLink);

    current.destroy();
    expect(store.pageBackLink()).toBeNull();
  });

  it('releases its registration once when ngOnDestroy is called directly', () => {
    const page = TestBed.runInInjectionContext(() => new TestPageComponent());
    const store = TestBed.inject(GlobalStore);
    const clearPageBackLink = vi.spyOn(store, 'clearPageBackLink');
    page.register(vi.fn());
    const registration = store.pageBackLink();

    page.ngOnDestroy();
    page.ngOnDestroy();

    expect(clearPageBackLink).toHaveBeenCalledExactlyOnceWith(registration);
    expect(store.pageBackLink()).toBeNull();
  });
});
