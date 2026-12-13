import React from "react";

export const BRAND_MARK_PATH =
  "M2 12C4 12 4 4 8 4C12.8 4 10.2 16 14 16H18L21 13L23 15L19 19H14C7.2 19 9.2 7 8 7C6.8 7 7 15 2 15Z";

interface BrandMarkIconProps {
  size?: number;
  className?: string;
}

/**
 * Voice wave that settles into a pen stroke. Draws in `currentColor` so it follows the
 * neutral foreground treatment of the surface that contains it.
 */
export function BrandMarkIcon({ size = 24, className }: BrandMarkIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path fill="currentColor" d={BRAND_MARK_PATH} />
    </svg>
  );
}
