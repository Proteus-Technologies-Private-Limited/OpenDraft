/**
 * A project's picture, by asset id. The web app's and the cloud's asset route
 * needs the signed-in user's token, which a bare `<img src>` can't send, so the
 * address comes from `useImageSrc`.
 */
import React, { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
import { useImageSrc } from '../hooks/useImageSrc';

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  projectId: string;
  assetId: string;
  alt: string;
}

const canWatch = typeof IntersectionObserver !== 'undefined';

/** With `loading="lazy"`, the picture is not fetched until it is nearly in view. */
const AssetImage: React.FC<Props> = ({ projectId, assetId, alt, loading, ...rest }) => {
  const ref = useRef<HTMLImageElement>(null);
  const [near, setNear] = useState(loading !== 'lazy' || !canWatch);
  useEffect(() => {
    const img = ref.current;
    if (near || !img) return;
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: '200px' });
    watcher.observe(img);
    return () => watcher.disconnect();
  }, [near]);
  const { url } = useImageSrc(near ? { assetId, projectId } : {});
  return <img {...rest} ref={ref} src={url || undefined} alt={alt} />;
};

export default AssetImage;
