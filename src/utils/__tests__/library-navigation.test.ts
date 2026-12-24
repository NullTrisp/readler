import { handleLibraryBack } from '../library-navigation';

describe('handleLibraryBack', () => {
  it('goes up from an active folder and consumes the back press', () => {
    const goUp = jest.fn();

    expect(handleLibraryBack(true, goUp)).toBe(true);
    expect(goUp).toHaveBeenCalledTimes(1);
  });

  it('does not consume back when no folder is active', () => {
    const goUp = jest.fn();

    expect(handleLibraryBack(false, goUp)).toBe(false);
    expect(goUp).not.toHaveBeenCalled();
  });
});
