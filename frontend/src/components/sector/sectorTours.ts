import { registerHelpTour } from '../../core/help';

registerHelpTour({
  id: 'sector-hex',
  title: 'Stage 02 · Sector Map',
  steps: [
    {
      id: 'params',
      target: '[data-tour="sector-params"]',
      title: 'Tune sector parameters',
      body: 'Adjust grid dimensions, stellar occupancy density, age distribution and metallicity live.',
    },
    {
      id: 'toolbar',
      target: '[data-tour="sector-toolbar"]',
      title: 'Switch views & edit systems',
      body: 'Toggle 3D WebGPU and 2D hex maps, switch astrophysical presets, or enter Architect Edit mode.',
    },
    {
      id: 'canvas',
      target: '[data-tour="sector-canvas"]',
      title: 'Navigate star systems',
      body: 'Click any star to inspect it, Shift+Click to claim it for an empire, or double-click / press Page Down to open its solar system.',
    },
    {
      id: 'inspector',
      target: '[data-tour="sector-inspector"]',
      title: 'System dossier & hyperlanes',
      body: 'Inspect stellar hierarchies, planetary biospheres, hyperlane neighbors and empire sovereignty.',
    },
  ],
});
