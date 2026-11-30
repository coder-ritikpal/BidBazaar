/**
 * Builds mouse and keyboard navigation props for interactive auction/listing cards
 * that also contain inner buttons or links (Edit, Delete, View, Add to Cart, Wishlist).
 */
export function getCardNavigationProps(targetPath, navigate) {
  if (!targetPath || typeof navigate !== 'function') {
    return {};
  }

  return {
    role: 'link',
    tabIndex: 0,
    onClick: (event) => {
      if (event.target.closest('button, a, input, select, textarea')) {
        return;
      }
      const selection = typeof window !== 'undefined' ? window.getSelection?.()?.toString() : '';
      if (selection) {
        return;
      }
      navigate(targetPath);
    },
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget) {
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        navigate(targetPath);
      }
    },
  };
}
