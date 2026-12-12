import { useEffect } from 'react';
import { installLiquidGlass } from './liquid-glass.js';
import './liquid-glass.css';

/**
 * Thin wrapper. The material is one CSS class; this only maps props to vars.
 * installLiquidGlass() is idempotent and safe to call from several cards.
 */
export default function LiquidGlass({
    radius = 24,
    blur = 0,
    tint = 'rgb(18 14 28 / 34%)',
    specular = 0.5,
    as: Tag = 'div',
    className = '',
    style,
    children,
    ...rest
}) {
    useEffect(() => {
        installLiquidGlass();
    }, []);

    return (
        <Tag
            className={`liquid-glass ${className}`}
            style={{
                '--lg-radius': `${radius}px`,
                '--lg-blur': `${blur}px`,
                '--lg-tint': tint,
                '--lg-specular': specular,
                ...style,
            }}
            {...rest}
        >
            {children}
        </Tag>
    );
}
