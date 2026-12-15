// RDR-10: let React Native's <Image> (Fresco) play animated WebP pages. GIFs already
// animate; prebuild's template leaves animated WebP off because iOS lacks it.
const { withGradleProperties } = require('expo/config-plugins');

function withAnimatedWebp(config) {
  return withGradleProperties(config, (c) => {
    const props = c.modResults.filter((p) => !(p.type === 'property' && p.key === 'expo.webp.animated'));
    props.push({ type: 'property', key: 'expo.webp.animated', value: 'true' });
    c.modResults = props;
    return c;
  });
}

module.exports = withAnimatedWebp;
