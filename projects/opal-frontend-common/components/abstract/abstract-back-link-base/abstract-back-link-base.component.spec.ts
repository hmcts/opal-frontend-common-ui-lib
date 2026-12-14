import { Component, OnDestroy } from '@angular/core';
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

@Component({ template: '' })
class TestPageWithTeardownComponent extends TestPageComponent implements OnDestroy {
  public destroyed = false;

  public ngOnDestroy(): void {
    this.destroyed = true;
  }
}

describe('AbstractBackLinkBaseComponent', () => {
  it('only shows a registration after opting in and clears the current registration on destruction', () => {
    const fixture = TestBed.createComponent(TestPageComponent);
    const store = TestBed.inject(GlobalStore);
    const clearPageBackLink = vi.spyOn(store, 'clearPageBackLink');
    expect(store.pageBackLink()).toBeNull();

    const firstAction = vi.fn();
    const latestAction = vi.fn();
    fixture.componentInstance.register(firstAction);
    fixture.componentInstance.register(latestAction);
    const registration = store.pageBackLink();
    const event = new MouseEvent('click');
    registration?.onClick?.(event);
    expect(latestAction).toHaveBeenCalledExactlyOnceWith(event);
    expect(firstAction).not.toHaveBeenCalled();

    fixture.destroy();
    expect(clearPageBackLink).toHaveBeenCalledExactlyOnceWith(registration);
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

  it('clears the Back link when a page with its own ngOnDestroy is destroyed', () => {
    const fixture = TestBed.createComponent(TestPageWithTeardownComponent);
    const store = TestBed.inject(GlobalStore);
    const onClick = vi.fn();
    fixture.componentInstance.register(onClick);
    fixture.detectChanges();
    expect(store.pageBackLink()?.onClick).toBe(onClick);

    fixture.destroy();

    expect(fixture.componentInstance.destroyed).toBe(true);
    expect(store.pageBackLink()).toBeNull();
  });
});
