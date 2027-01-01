// What a page has and Node has not. A frame comes as soon as it can, by a timer that a test can wind on.
global.window = global;
global.requestAnimationFrame = (draw) => setTimeout(() => draw(Date.now()), 0);
global.cancelAnimationFrame = (frame) => clearTimeout(frame);

global.__DEV__ = true;
global.IS_REACT_ACT_ENVIRONMENT = true;
