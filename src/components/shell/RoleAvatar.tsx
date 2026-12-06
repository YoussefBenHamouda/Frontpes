/**
 * Stylized, softly lit portrait avatars for the three demo profiles.
 * Purely decorative (aria-hidden); every paint comes from CSS tokens
 * (`.avatar-*` classes in index.css), so both themes stay in sync.
 */
import { useId } from 'react';
import type { Role } from '@/types';

interface RoleAvatarProps {
  readonly role: Role;
  /** `md` for login cards, `sm` for the top-bar role switcher. */
  readonly size?: 'md' | 'sm';
}

function Hair({ role }: { readonly role: Role }) {
  if (role === 'client') {
    // Short textured crop.
    return <path className="avatar-hair" d="M15.2 21.5c-.6-6.6 3.6-11 8.9-11 5.6 0 9.4 4 8.7 10.7-1.1-2.6-3.4-4.3-6.2-4.7-2.4 1.6-6.3 2-9.3 1.2-1 .9-1.7 2.2-2.1 3.8Z" />;
  }
  if (role === 'supervisor') {
    // Neat side part.
    return <path className="avatar-hair" d="M15.4 22c-1-7 3.2-11.6 8.8-11.6 5.4 0 9.3 3.8 8.5 10.9-.9-3.3-2.7-5.3-5.1-6.1-3.6 1.8-8.2 2.5-11.2 2.4-.6 1.3-.9 2.8-1 4.4Z" />;
  }
  // Admin: longer hair framing the face, falling to the shoulders.
  return <path className="avatar-hair" d="M13.6 31.5c-1.4-4-1.6-8.3-.6-12 1.3-5.1 5.4-8.4 11-8.4 5.8 0 9.6 3.6 10.8 8.6.9 3.8.5 8-1 11.8-1-.6-1.8-1.6-2.3-2.8.7-3.2.6-6.4-.3-8.9-2.6-.6-5.5-2.2-7.2-4.4-1.8 2.5-5 4.3-8.2 4.9-.8 2.7-.8 5.6 0 8.4-.6 1.2-1.3 2.1-2.2 2.8Z" />;
}

function Accessory({ role }: { readonly role: Role }) {
  if (role === 'supervisor') {
    // Control-room headset with a boom microphone.
    return (
      <g>
        <path className="avatar-gear-line" d="M14.6 23.2c-.4-6.9 4-11.4 9.4-11.4s9.8 4.5 9.4 11.4" />
        <rect className="avatar-gear" x="12.6" y="21.2" width="3.6" height="6" rx="1.6" />
        <rect className="avatar-gear" x="31.8" y="21.2" width="3.6" height="6" rx="1.6" />
        <path className="avatar-gear-line" d="M14.6 26.6c.6 3.3 3.2 5 6.6 5.2" />
        <circle className="avatar-gear" cx="21.6" cy="31.8" r="1.2" />
      </g>
    );
  }
  if (role === 'admin') {
    // Thin rounded glasses.
    return (
      <g className="avatar-glasses">
        <rect x="17.4" y="21.3" width="5.6" height="4" rx="1.8" />
        <rect x="25" y="21.3" width="5.6" height="4" rx="1.8" />
        <path d="M23 22.9h2" />
      </g>
    );
  }
  return null;
}

export function RoleAvatar({ role, size = 'md' }: RoleAvatarProps) {
  const id = useId().replace(/:/g, '');
  const skin = `${id}-skin`;
  const shirt = `${id}-shirt`;
  const clip = `${id}-clip`;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 48 48"
      data-role={role}
      className={size === 'sm' ? 'role-avatar role-avatar-sm' : 'role-avatar'}
    >
      <defs>
        <radialGradient id={skin} cx="38%" cy="32%" r="75%">
          <stop offset="0%" className="avatar-skin-hi" />
          <stop offset="100%" className="avatar-skin-lo" />
        </radialGradient>
        <linearGradient id={shirt} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" className="avatar-shirt-hi" />
          <stop offset="100%" className="avatar-shirt-lo" />
        </linearGradient>
        <clipPath id={clip}>
          <circle cx="24" cy="24" r="24" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <circle className="avatar-backdrop" cx="24" cy="24" r="24" />
        <ellipse className="avatar-glow" cx="17" cy="13" rx="15" ry="11" />
        {/* Shoulders and collar. */}
        <path fill={`url(#${shirt})`} d="M6.5 50c.6-8.6 6.6-14.2 17.5-14.2S41 41.4 41.5 50Z" />
        <path className="avatar-collar" d="M19.6 36.4 24 41.2l4.4-4.8c-1.3-.4-2.8-.6-4.4-.6s-3.1.2-4.4.6Z" />
        {/* Neck and head. */}
        <path className="avatar-neck" d="M20.8 30.5h6.4v5.6c-1 .9-2 1.3-3.2 1.3s-2.2-.4-3.2-1.3Z" />
        <ellipse className="avatar-ear" cx="15.7" cy="23.6" rx="1.4" ry="2.1" />
        <ellipse className="avatar-ear" cx="32.3" cy="23.6" rx="1.4" ry="2.1" />
        <ellipse fill={`url(#${skin})`} cx="24" cy="22.8" rx="8.4" ry="9.6" />
        <Hair role={role} />
        <Accessory role={role} />
        {/* Rim light along the top-left edge. */}
        <circle className="avatar-rim" cx="24" cy="24" r="23.25" />
      </g>
    </svg>
  );
}
