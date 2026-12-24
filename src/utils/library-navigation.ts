export function handleLibraryBack(isInsideFolder: boolean, goUp: () => void): boolean {
  if (!isInsideFolder) return false;
  goUp();
  return true;
}
