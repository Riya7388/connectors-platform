import React, { useEffect, useRef } from "react";

/** A silent looping picture. It plays only while on screen, and stays still under reduced motion. */
export const MotionTile: React.FC<{ video: string; poster: string; className?: string }> = ({ video, poster, className = "" }) => {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const media = ref.current!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !still.matches) media.play().catch(() => undefined);
      else media.pause();
    });
    observer.observe(media);
    return () => observer.disconnect();
  }, []);

  return <video ref={ref} src={video} poster={poster} muted loop playsInline preload="none" aria-hidden="true" className={`w-full object-cover ${className}`} />;
};
