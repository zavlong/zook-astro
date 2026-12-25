import { registerHelpTour } from '../../core/help';

registerHelpTour({
  id: 'galaxy-gen',
  title: 'Stage 01 · Galaxy Map',
  steps: [
    {
      id: 'params',
      target: '[data-tour="galaxy-params"]',
      title: 'Shape the galaxy live',
      body: 'Adjust morphology, spiral arm mechanics, physical radius and density — the 3D scene updates live without blocking modals.',
    },
    {
      id: 'toolbar',
      target: '[data-tour="galaxy-toolbar"]',
      title: 'View & mode controls',
      body: 'Switch between 3D WebGPU and 2D hex maps, toggle Game mode, or search any sector coordinate.',
    },
    {
      id: 'canvas',
      target: '[data-tour="galaxy-canvas"]',
      title: 'Explore and zoom in',
      body: 'Click any sector to inspect its stellar population, or double-click / press Page Down to open its 50×50 sector hex grid.',
    },
    {
      id: 'inspector',
      target: '[data-tour="galaxy-inspector"]',
      title: 'Sector dossier',
      body: 'Rename sectors, populate empty hexes, or export sectors in Stellaris, SpaceEngine or JSON formats.',
    },
  ],
});
