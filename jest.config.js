/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'jsdom',
  // Resolve .js and .jsx extensions
  moduleFileExtensions: ['js', 'jsx', 'ts', 'tsx', 'json'],
  // Ignore Next.js build output and node_modules
  testPathIgnorePatterns: ['/node_modules/', '/.next/'],
  // Use an isolated Babel config so Next.js keeps using SWC for production builds
  transform: {
    '^.+\\.[jt]sx?$': ['babel-jest', { configFile: './babel.jest.config.js' }],
  },
}
