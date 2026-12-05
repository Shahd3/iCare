// Tests don't draw illustrations: every imported .svg is an empty view.
const React = require("react");
const { View } = require("react-native");

module.exports = function SvgMock(props) {
  return React.createElement(View, { testID: props.testID });
};
module.exports.default = module.exports;
