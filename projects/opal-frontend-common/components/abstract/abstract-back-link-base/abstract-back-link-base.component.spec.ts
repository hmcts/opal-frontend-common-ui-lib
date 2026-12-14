import { Component, OnDestroy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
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

  public ngOnDestroy(): void {
    this.destroyed = true;
  }
}

describe('AbstractBackLinkBaseComponent', () => {
  it('runs the latest Back action and clears it when the page is destroyed', () => {
    const fixture = TestBed.createComponent(TestPageComponent);
    const store = TestBed.inject(GlobalStore);
    expect(store.pageBackLink()).toBeNull();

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
    expect(store.pageBackLink()).toBeNull();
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
    expect(store.pageBackLink()?.path).toBe(path);

    current.destroy();
    expect(store.pageBackLink()).toBeNull();
  });

  it('clears only the calling page’s Back link when passed null', () => {
    const first = TestBed.createComponent(TestPageComponent).componentInstance;
    const second = TestBed.createComponent(TestPageComponent).componentInstance;
    const store = TestBed.inject(GlobalStore);

    first.registerPath(null);
    expect(store.pageBackLink()).toBeNull();

    first.registerPath('/previous');
    second.registerPath('/previous');
    first.registerPath(null);
    expect(store.pageBackLink()?.path).toBe('/previous');

    second.registerPath(null);
    expect(store.pageBackLink()).toBeNull();
    second.registerPath('/after-clear');
    expect(store.pageBackLink()?.path).toBe('/after-clear');
  });

  it('clears the Back link when a page with its own ngOnDestroy is destroyed', () => {
    const fixture = TestBed.createComponent(TestPageWithTeardownComponent);
    const store = TestBed.inject(GlobalStore);
    fixture.componentInstance.registerPath('/previous');
    fixture.detectChanges();
    expect(store.pageBackLink()?.path).toBe('/previous');

    fixture.destroy();

    expect(fixture.componentInstance.destroyed).toBe(true);
    expect(store.pageBackLink()).toBeNull();
  });
});
