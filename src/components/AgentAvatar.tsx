import { Headset } from 'lucide-react';
import { useState } from 'react';

interface AgentAvatarProps {
  size?: 'sm' | 'md';
}

const AVATAR_SRC = '/src/assets/images/support_agent_avatar_1796494500726.jpg';

export function AgentAvatar({ size = 'md' }: AgentAvatarProps) {
  const [imageError, setImageError] = useState(false);

  const dimensions =
    size === 'sm' ? 'h-8 w-8 rounded-lg' : 'h-9 w-9 rounded-xl';

  if (imageError) {
    return (
      <div
        className={`${dimensions} flex shrink-0 items-center justify-center bg-sky-100 text-sky-700 border border-sky-200`}
        aria-hidden="true"
      >
        <Headset className="h-4 w-4" />
      </div>
    );
  }

  return (
    <img
      src={AVATAR_SRC}
      alt="Clara, Customer Support Assistant"
      referrerPolicy="no-referrer"
      onError={() => setImageError(true)}
      className={`${dimensions} shrink-0 object-cover border border-sky-100 bg-sky-50`}
    />
  );
}
