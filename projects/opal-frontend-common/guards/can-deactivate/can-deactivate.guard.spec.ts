import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { ICanDeactivateCanComponentDeactivate } from './interfaces/can-deactivate-can-component-deactivate.interface';
import { canDeactivateGuard } from './can-deactivate.guard';
import { afterEach, describe, beforeEach, it, vi, expect } from 'vitest';

describe('canDeactivateGuard', () => {
  let mockComponent: ICanDeactivateCanComponentDeactivate;
  let mockCurrentRoute: ActivatedRouteSnapshot;
  let mockCurrentState: RouterStateSnapshot;
  let mockNextState: RouterStateSnapshot;

  beforeEach(() => {
    TestBed.configureTestingModule({});

    mockCurrentRoute = {} as ActivatedRouteSnapshot;
    mockCurrentState = {} as RouterStateSnapshot;
    mockNextState = {} as RouterStateSnapshot;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([false, true])('uses the supplied message and returns the confirmation result %s', (discard) => {
    const confirm = vi.spyOn(globalThis, 'confirm').mockReturnValue(discard);
    const editor = { canDeactivate: () => false, unsavedChangesMessage: 'Discard unsaved changes to this account?' };

    expect(canDeactivateGuard(editor, mockCurrentRoute, mockCurrentState, mockNextState)).toBe(discard);
    expect(confirm).toHaveBeenCalledExactlyOnceWith('Discard unsaved changes to this account?');
  });

  it('should return true if canDeactivate method of component returns true', () => {
    const confirm = vi.spyOn(globalThis, 'confirm');
    mockComponent = {
      canDeactivate: vi.fn().mockReturnValue(true),
    };

    const result = canDeactivateGuard(mockComponent, mockCurrentRoute, mockCurrentState, mockNextState);

    expect(result).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(mockComponent.canDeactivate).toHaveBeenCalled();
  });

  it('should return false if canDeactivate method of component returns false and user clicks Cancel', () => {
    mockComponent = {
      canDeactivate: vi.fn().mockReturnValue(false),
    };

    vi.spyOn(globalThis, 'confirm').mockReturnValue(false); // Simulate user clicking Cancel

    const result = canDeactivateGuard(mockComponent, mockCurrentRoute, mockCurrentState, mockNextState);

    expect(result).toBe(false);
    expect(mockComponent.canDeactivate).toHaveBeenCalled();
    expect(window.confirm).toHaveBeenCalledWith(
      'WARNING: Are you sure you want to leave this page? Any information you entered will be lost.',
    );
  });

  it('should return true if canDeactivate method of component returns false and user clicks OK', () => {
    mockComponent = {
      canDeactivate: vi.fn().mockReturnValue(false),
    };

    vi.spyOn(globalThis, 'confirm').mockReturnValue(true); // Simulate user clicking OK

    const result = canDeactivateGuard(mockComponent, mockCurrentRoute, mockCurrentState, mockNextState);

    expect(result).toBe(true);
    expect(mockComponent.canDeactivate).toHaveBeenCalled();
    expect(window.confirm).toHaveBeenCalledWith(
      'WARNING: Are you sure you want to leave this page? Any information you entered will be lost.',
    );
  });
});
