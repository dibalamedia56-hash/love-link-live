import React from 'react';

interface LoveLinkLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
}

export const LoveLinkLogo: React.FC<LoveLinkLogoProps> = ({ size = 'md', showTagline = false }) => {
  const iconDim = size === 'sm' ? 'w-9 h-9' : size === 'lg' ? 'w-14 h-14' : 'w-11 h-11';
  const textSize = size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-3xl' : 'text-xl';

  return (
    <div className="inline-flex items-center gap-3.5 select-none">
      <div className={`relative ${iconDim} rounded-2xl bg-gradient-to-br from-purple-500 via-violet-600 to-fuchsia-600 p-[1.5px] shadow-lg shadow-purple-900/50 shrink-0`}>
        <div className="w-full h-full bg-[#090710] rounded-[14px] flex items-center justify-center relative overflow-hidden">
          <div className="absolute inset-0 bg-radial from-purple-600/25 via-transparent to-transparent" />
          <svg
            viewBox="0 0 40 40"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-[72%] h-[72%] relative z-10"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="llHeartGrad" x1="4" y1="6" x2="36" y2="34" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E9D5FF" />
                <stop offset="50%" stopColor="#C084FC" />
                <stop offset="100%" stopColor="#A855F7" />
              </linearGradient>
              <linearGradient id="llLinkGrad" x1="10" y1="20" x2="30" y2="20" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#F3E8FF" />
                <stop offset="100%" stopColor="#D8B4FE" />
              </linearGradient>
            </defs>
            {/* Outer Heart Silhouette */}
            <path
              d="M20 33.5C20 33.5 6.5 25.1 6.5 14.8C6.5 10.2 10.1 6.8 14.4 6.8C17.1 6.8 19.1 8.2 20 9.9C20.9 8.2 22.9 6.8 25.6 6.8C29.9 6.8 33.5 10.2 33.5 14.8C33.5 25.1 20 33.5 20 33.5Z"
              stroke="url(#llHeartGrad)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="rgba(147, 51, 234, 0.16)"
            />
            {/* Connection Chain / Interlocking Nodes inside the Heart */}
            <path
              d="M14.2 18.2H17.3M22.7 18.2H25.8"
              stroke="url(#llLinkGrad)"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <rect
              x="16.2"
              y="15.2"
              width="7.6"
              height="6"
              rx="3"
              stroke="#F5D0FE"
              strokeWidth="2"
            />
            <circle cx="12.6" cy="18.2" r="2.1" fill="#E9D5FF" />
            <circle cx="27.4" cy="18.2" r="2.1" fill="#C084FC" />
          </svg>
        </div>
      </div>

      <div className="flex flex-col">
        <span className={`${textSize} font-extrabold tracking-tight bg-gradient-to-r from-white via-purple-200 to-purple-400 bg-clip-text text-transparent whitespace-nowrap`}>
          LOVE LINK
        </span>
        {showTagline && (
          <span className="text-xs text-purple-300/90 font-medium tracking-wide">
            Connect People. Build Connections.
          </span>
        )}
      </div>
    </div>
  );
};
