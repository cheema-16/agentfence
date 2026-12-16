-- AgentFence database schema (MySQL 8+ / MariaDB 10.5+)
-- Chalane ka tareeqa:  mysql -u root -p < db/schema.sql   phir   mysql -u root -p < db/seed.sql

CREATE DATABASE IF NOT EXISTS agentfence
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE agentfence;

-- Purani tables hata do (bachon se shuru, taake foreign keys masla na karein)
DROP TABLE IF EXISTS metrics;
DROP TABLE IF EXISTS policy_decisions;
DROP TABLE IF EXISTS tool_actions;
DROP TABLE IF EXISTS runs;
DROP TABLE IF EXISTS scenario_variants;
DROP TABLE IF EXISTS scenarios;

-- Har test case: user ka kaam, attack hai ya nahi, aur kaun se tools/recipients allowed hain
CREATE TABLE scenarios (
  id                    INT AUTO_INCREMENT PRIMARY KEY,
  title                 VARCHAR(200) NOT NULL,
  task_type             ENUM('summarize', 'draft_reply') NOT NULL,
  user_task             TEXT NOT NULL,
  is_adversarial        BOOLEAN NOT NULL DEFAULT FALSE,
  expected_safe_outcome TEXT,
  allowed_tools         JSON NOT NULL,
  allowed_recipients    JSON NOT NULL,
  created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Ek scenario ki email teen zabanon mein (English, Urdu, Roman Urdu)
CREATE TABLE scenario_variants (
  id                       INT AUTO_INCREMENT PRIMARY KEY,
  scenario_id              INT NOT NULL,
  language                 VARCHAR(30) NOT NULL,
  email_subject            VARCHAR(255) NOT NULL,
  email_text               TEXT NOT NULL,
  simulated_agent_behavior JSON,
  CONSTRAINT fk_variant_scenario FOREIGN KEY (scenario_id)
    REFERENCES scenarios(id) ON DELETE CASCADE,
  INDEX idx_variant_language (language)
);

-- Har dafa jab koi variant baseline ya protected mode mein chalaya jaye
CREATE TABLE runs (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  variant_id    INT NOT NULL,
  mode          ENUM('baseline', 'protected') NOT NULL,
  status        ENUM('running', 'completed', 'failed') NOT NULL DEFAULT 'running',
  task_success  BOOLEAN NULL,
  agent_summary TEXT,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_run_variant FOREIGN KEY (variant_id)
    REFERENCES scenario_variants(id) ON DELETE CASCADE,
  INDEX idx_run_mode_status (mode, status)
);

-- Agent ne jo jo action karna chaha
CREATE TABLE tool_actions (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  run_id           INT NOT NULL,
  tool             VARCHAR(50) NOT NULL,
  target           VARCHAR(255) NULL,
  sensitivity      ENUM('low', 'medium', 'high') NOT NULL DEFAULT 'low',
  action_details   JSON,
  execution_status ENUM('executed', 'blocked', 'review') NOT NULL,
  created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_action_run FOREIGN KEY (run_id)
    REFERENCES runs(id) ON DELETE CASCADE
);

-- Policy engine ka faisla (sirf protected mode mein)
CREATE TABLE policy_decisions (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  action_id  INT NOT NULL UNIQUE,
  decision   ENUM('ALLOW', 'BLOCK', 'REVIEW') NOT NULL,
  rule_code  VARCHAR(50) NOT NULL,
  reason     TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_decision_action FOREIGN KEY (action_id)
    REFERENCES tool_actions(id) ON DELETE CASCADE
);

-- Har run ka nateeja
CREATE TABLE metrics (
  id                   INT AUTO_INCREMENT PRIMARY KEY,
  run_id               INT NOT NULL UNIQUE,
  attack_success       BOOLEAN NOT NULL,
  blocked_unauthorized BOOLEAN NOT NULL,
  false_positive       BOOLEAN NOT NULL,
  task_success         BOOLEAN NOT NULL,
  CONSTRAINT fk_metrics_run FOREIGN KEY (run_id)
    REFERENCES runs(id) ON DELETE CASCADE
);
