'use client';

import React, { useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';

interface MermaidDiagramProps {
  chart: string;
}

// Initialize mermaid
mermaid.initialize({
  startOnLoad: false,
  theme: 'dark',
  securityLevel: 'loose',
  fontFamily: 'Inter, sans-serif',
});

export default function MermaidDiagram({ chart }: MermaidDiagramProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<string>('');
  const [error, setError] = useState<string | null>(null);
  const idRef = useRef(`mermaid-${Math.random().toString(36).slice(2, 11)}`);

  useEffect(() => {
    let isMounted = true;
    const id = idRef.current;
    
    const renderDiagram = async () => {
      try {
        if (!chart) return;
        
        // Clean the chart string (sometimes the LLM includes ```mermaid backticks inside)
        const cleanChart = chart.replace(/```mermaid/g, '').replace(/```/g, '').trim();
        
        const { svg } = await mermaid.render(id, cleanChart);
        
        if (isMounted && containerRef.current) {
          svgRef.current = svg;
          containerRef.current.innerHTML = svg;
          setError(null);
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : String(err));
          // Mermaid sometimes leaves a detached element in the DOM on error
          const el = document.getElementById(id);
          if (el) el.remove();
        }
      }
    };

    renderDiagram();
    
    return () => {
      isMounted = false;
    };
  }, [chart]);

  const handleDownload = () => {
    if (!svgRef.current) return;
    const blob = new Blob([svgRef.current], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'workflow-diagram.svg';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mermaid-container">
      <div className="mermaid-header">
        <span className="mermaid-title">Workflow Diagram</span>
        <button 
          className="btn btn-ghost" 
          onClick={handleDownload}
          disabled={!!error}
          style={{ fontSize: '12px', padding: '4px 8px' }}
        >
          ⬇️ Download SVG
        </button>
      </div>
      
      {error ? (
        <div style={{ color: 'var(--red)', fontSize: '13px', padding: '12px', background: 'var(--red-bg)', borderRadius: 'var(--radius-sm)' }}>
          Failed to render diagram: {error}
        </div>
      ) : (
        <div 
          className="mermaid-diagram"
          ref={containerRef}
          style={{ display: 'flex', justifyContent: 'center' }}
        />
      )}
    </div>
  );
}
