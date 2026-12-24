import { handleLibraryBack } from '../library-navigation';

describe('handleLibraryBack', () => {
  it('resets an active folder and consumes the back press', () => {
    const resetFolder = jest.fn();

    expect(handleLibraryBack('Comics', resetFolder)).toBe(true);
    expect(resetFolder).toHaveBeenCalledTimes(1);
  });

  it('does not consume back when no folder is active', () => {
    const resetFolder = jest.fn();

    expect(handleLibraryBack('all', resetFolder)).toBe(false);
    expect(resetFolder).not.toHaveBeenCalled();
  });
});
