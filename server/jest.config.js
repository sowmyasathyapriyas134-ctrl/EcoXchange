module.exports = {
  testEnvironment: "node",
  testMatch: ["**/tests/**/*.test.js"],
  testPathIgnorePatterns: ["/node_modules/", "security-phase1\\.test\\.js$"],
  setupFilesAfterEnv: ["<rootDir>/tests/setup.js"],
  collectCoverageFrom: [
    "src/**/*.js",
    "!src/server.js",
    "!src/seeds/**",
    "!src/seed-*.js",
    "!src/dbAudit.js",
    "!src/testUserRoles.js",
    "!src/verifyAuthFlows.js",
    "!src/verifyPhase14.js",
  ],
  coverageDirectory: "coverage",
  coverageReporters: ["text", "text-summary", "lcov", "html"],
  testTimeout: 30000,
  verbose: true,
  forceExit: true,
  clearMocks: true,
};

