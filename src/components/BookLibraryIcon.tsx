import React from 'react';

interface BookLibraryIconProps {
  size?: number;
  className?: string;
}

export function BookLibraryIcon({ size = 16, className = '' }: BookLibraryIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H9a3 3 0 0 1 3 3v15a2.5 2.5 0 0 0-2.5-2.5H4.5A2.5 2.5 0 0 1 2 16V5.5Z" />
      <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H15a3 3 0 0 0-3 3v15a2.5 2.5 0 0 1 2.5-2.5h5A2.5 2.5 0 0 0 22 16V5.5Z" />
      <path d="M5.5 7.5h3" />
      <path d="M5.5 11h3" />
      <path d="M15.5 7.5h3" />
      <path d="M15.5 11h3" />
    </svg>
  );
}
