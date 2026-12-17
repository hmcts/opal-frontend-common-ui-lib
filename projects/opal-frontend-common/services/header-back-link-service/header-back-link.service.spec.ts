import { Component, DestroyRef, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { HeaderBackLinkService } from './header-back-link.service';
import { HeaderBackLink } from './header-back-link.types';

@Component({ template: '' })
class RegistrationOwnerComponent {
  public readonly destroyRef = inject(DestroyRef);
}

describe('HeaderBackLinkService', () => {
  it('starts without a Back link and follows page state', () => {
    TestBed.configureTestingModule({ imports: [RegistrationOwnerComponent] });
    const service = TestBed.inject(HeaderBackLinkService);
    const owner = TestBed.createComponent(RegistrationOwnerComponent);
    const source = signal<HeaderBackLink | null>(null);

    expect(service.current()).toBeNull();
    service.register(source, owner.componentInstance.destroyRef);
    expect(service.current()).toBeNull();

    const link: HeaderBackLink = { kind: 'action', onClick: () => undefined };
    source.set(link);
    expect(service.current()).toBe(link);

    source.set(null);
    expect(service.current()).toBeNull();
    owner.destroy();
  });

  it('restores the parent when a nested owner is destroyed', () => {
    TestBed.configureTestingModule({ imports: [RegistrationOwnerComponent] });
    const service = TestBed.inject(HeaderBackLinkService);
    const parent = TestBed.createComponent(RegistrationOwnerComponent);
    const child = TestBed.createComponent(RegistrationOwnerComponent);
    const parentLink: HeaderBackLink = { kind: 'action', onClick: () => undefined, label: 'Parent' };
    const childLink: HeaderBackLink = { kind: 'action', onClick: () => undefined, label: 'Child' };
    const childSource = signal<HeaderBackLink | null>(childLink);

    service.register(signal(parentLink), parent.componentInstance.destroyRef);
    service.register(childSource, child.componentInstance.destroyRef);
    expect(service.current()).toBe(childLink);

    childSource.set(null);
    expect(service.current()).toBe(parentLink);
    childSource.set(childLink);
    expect(service.current()).toBe(childLink);

    child.destroy();
    expect(service.current()).toBe(parentLink);
    parent.destroy();
    expect(service.current()).toBeNull();
  });

  it('does not clear a newer registration when an older owner is destroyed', () => {
    TestBed.configureTestingModule({ imports: [RegistrationOwnerComponent] });
    const service = TestBed.inject(HeaderBackLinkService);
    const oldOwner = TestBed.createComponent(RegistrationOwnerComponent);
    const newOwner = TestBed.createComponent(RegistrationOwnerComponent);
    const oldLink: HeaderBackLink = { kind: 'action', onClick: () => undefined, label: 'Old' };
    const newLink: HeaderBackLink = { kind: 'action', onClick: () => undefined, label: 'New' };

    service.register(signal(oldLink), oldOwner.componentInstance.destroyRef);
    service.register(signal(newLink), newOwner.componentInstance.destroyRef);
    oldOwner.destroy();

    expect(service.current()).toBe(newLink);
    newOwner.destroy();
    expect(service.current()).toBeNull();
  });

  it('can suspend a retained route and dispose its registration', () => {
    TestBed.configureTestingModule({ imports: [RegistrationOwnerComponent] });
    const service = TestBed.inject(HeaderBackLinkService);
    const owner = TestBed.createComponent(RegistrationOwnerComponent);
    const link: HeaderBackLink = { kind: 'action', onClick: () => undefined };
    const registration = service.register(signal(link), owner.componentInstance.destroyRef);

    registration.setActive(false);
    expect(service.current()).toBeNull();
    registration.setActive(true);
    expect(service.current()).toBe(link);
    registration.dispose();
    registration.dispose();
    expect(service.current()).toBeNull();
    owner.destroy();
  });
});
