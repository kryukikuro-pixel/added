const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const APPLICATIONS_FILE = path.join(__dirname, "data", "applications.json");
const BANNED_IPS_FILE = path.join(__dirname, "data", "bannedIps.json");
const SETTINGS_FILE = path.join(__dirname, "data", "settings.json");

const MAX_APPLICATIONS_PER_IP = 2;

const ALLOWED_IPS = [
  "220.89.72.182",
  "::1",
  "127.0.0.1"
];

app.set("trust proxy", true);
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function ensureFile(filePath, defaultValue) {
  const dir = path.dirname(filePath);

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultValue, null, 2), "utf8");
  }
}

function readJson(filePath, defaultValue) {
  ensureFile(filePath, defaultValue);

  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return defaultValue;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

function normalizeIp(ip) {
  if (!ip) return "";
  if (ip.startsWith("::ffff:")) return ip.replace("::ffff:", "");
  return ip;
}

function isAdminIp(ip) {
  return ALLOWED_IPS.includes(normalizeIp(ip));
}

function generateId() {
  return Date.now() + "_" + Math.random().toString(36).slice(2, 10);
}

function getApplications() {
  return readJson(APPLICATIONS_FILE, []);
}

function saveApplications(data) {
  writeJson(APPLICATIONS_FILE, data);
}

function getBannedIps() {
  return readJson(BANNED_IPS_FILE, []);
}

function saveBannedIps(data) {
  writeJson(BANNED_IPS_FILE, data);
}

function getSettings() {
  return readJson(SETTINGS_FILE, {
    homeDescription: "깔끔한 시스템과 안정적인 운영을 목표로 하는 한국 마인크래프트 서버입니다.",
    applyDescription: "아래에 마인크래프트 닉네임을 입력하면 관리자가 확인할 수 있습니다."
  });
}

function saveSettings(data) {
  writeJson(SETTINGS_FILE, data);
}

app.get("/api/settings", (req, res) => {
  return res.json(getSettings());
});

app.post("/api/apply", (req, res) => {
  const { playerName } = req.body;
  const clientIp = normalizeIp(req.ip);

  const bannedIps = getBannedIps();
  if (bannedIps.includes(clientIp)) {
    return res.status(403).json({
      message: "차단된 IP이므로 가입 신청을 할 수 없습니다."
    });
  }

  if (!playerName || typeof playerName !== "string") {
    return res.status(400).json({ message: "닉네임이 올바르지 않습니다." });
  }

  const trimmedName = playerName.trim();

  if (trimmedName.length < 2 || trimmedName.length > 16) {
    return res.status(400).json({ message: "닉네임은 2자 이상 16자 이하만 가능합니다." });
  }

  if (!/^[a-zA-Z0-9_]+$/.test(trimmedName)) {
    return res.status(400).json({ message: "닉네임은 영문, 숫자, 밑줄(_)만 사용할 수 있습니다." });
  }

  const applications = getApplications();

  const sameIpPendingCount = applications.filter(app =>
    app.ip === clientIp && app.status === "pending"
  ).length;

  if (sameIpPendingCount >= MAX_APPLICATIONS_PER_IP) {
    return res.status(429).json({
      message: "한 IP당 대기 중인 가입 신청은 최대 2개까지만 가능합니다."
    });
  }

  const alreadyPendingSameName = applications.some(app =>
    app.playerName.toLowerCase() === trimmedName.toLowerCase() &&
    app.status === "pending"
  );

  if (alreadyPendingSameName) {
    return res.status(409).json({
      message: "이미 대기 중인 같은 닉네임 신청이 있습니다."
    });
  }

  applications.push({
    id: generateId(),
    playerName: trimmedName,
    ip: clientIp,
    status: "pending",
    createdAt: new Date().toISOString()
  });

  saveApplications(applications);

  return res.json({
    message: `가입 신청이 정상적으로 접수되었습니다. (${sameIpPendingCount + 1}/${MAX_APPLICATIONS_PER_IP})`
  });
});

app.get("/api/applications", (req, res) => {
  const clientIp = normalizeIp(req.ip);

  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  return res.json(getApplications());
});

app.post("/api/admin/ban-ip", (req, res) => {
  const clientIp = normalizeIp(req.ip);
  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  const { ip } = req.body;
  const targetIp = normalizeIp(ip);

  if (!targetIp) {
    return res.status(400).json({ message: "차단할 IP가 올바르지 않습니다." });
  }

  const bannedIps = getBannedIps();

  if (!bannedIps.includes(targetIp)) {
    bannedIps.push(targetIp);
    saveBannedIps(bannedIps);
  }

  return res.json({ message: "IP가 차단되었습니다." });
});

app.post("/api/admin/unban-ip", (req, res) => {
  const clientIp = normalizeIp(req.ip);
  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  const { ip } = req.body;
  const targetIp = normalizeIp(ip);

  const bannedIps = getBannedIps().filter(item => item !== targetIp);
  saveBannedIps(bannedIps);

  return res.json({ message: "IP 차단이 해제되었습니다." });
});

app.get("/api/admin/banned-ips", (req, res) => {
  const clientIp = normalizeIp(req.ip);
  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  return res.json(getBannedIps());
});

app.post("/api/admin/application-status", (req, res) => {
  const clientIp = normalizeIp(req.ip);
  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  const { id, status } = req.body;

  if (!id || !["accepted", "rejected"].includes(status)) {
    return res.status(400).json({ message: "요청 값이 올바르지 않습니다." });
  }

  const applications = getApplications();
  const target = applications.find(item => item.id === id);

  if (!target) {
    return res.status(404).json({ message: "신청을 찾을 수 없습니다." });
  }

  target.status = status;
  target.processedAt = new Date().toISOString();

  saveApplications(applications);

  return res.json({
    message: status === "accepted" ? "신청을 수락했습니다." : "신청을 거절했습니다."
  });
});

app.post("/api/admin/settings", (req, res) => {
  const clientIp = normalizeIp(req.ip);
  if (!isAdminIp(clientIp)) {
    return res.status(403).json({ message: "이 IP에서는 접근할 수 없습니다." });
  }

  const { homeDescription, applyDescription } = req.body;

  if (
    typeof homeDescription !== "string" ||
    typeof applyDescription !== "string"
  ) {
    return res.status(400).json({ message: "설정 값이 올바르지 않습니다." });
  }

  saveSettings({
    homeDescription: homeDescription.trim(),
    applyDescription: applyDescription.trim()
  });

  return res.json({ message: "사이트 문구가 저장되었습니다." });
});

app.get("/admin", (req, res) => {
  const clientIp = normalizeIp(req.ip);

  if (!isAdminIp(clientIp)) {
    return res.status(403).send(`
      <!DOCTYPE html>
      <html lang="ko">
      <head>
        <meta charset="UTF-8" />
        <title>접근 불가</title>
        <style>
          body {
            background: #111;
            color: white;
            font-family: Arial, sans-serif;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            margin: 0;
          }
          .box {
            background: #1b1b1b;
            padding: 28px;
            border-radius: 18px;
            border: 1px solid #333;
          }
        </style>
      </head>
      <body>
        <div class="box">
          <h1>접근 불가</h1>
          <p>허용된 IP에서만 신청자 목록을 볼 수 있습니다.</p>
        </div>
      </body>
      </html>
    `);
    return;
  }

  res.send(`
    <!DOCTYPE html>
    <html lang="ko">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>관리자 페이지</title>
      <style>
        body {
          margin: 0;
          font-family: Arial, sans-serif;
          background: #0d0d0d;
          color: #f4f4f4;
          padding: 24px;
        }
        .wrap {
          max-width: 1100px;
          margin: 0 auto;
        }
        .card {
          background: #171717;
          border: 1px solid #2d2d2d;
          border-radius: 22px;
          padding: 24px;
          margin-bottom: 20px;
        }
        h1,h2 {
          margin-top: 0;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 18px;
        }
        th, td {
          text-align: left;
          padding: 12px;
          border-bottom: 1px solid #2e2e2e;
          vertical-align: top;
        }
        th {
          color: #cfcfcf;
        }
        button {
          background: white;
          color: black;
          border: none;
          border-radius: 10px;
          padding: 8px 12px;
          font-weight: 700;
          cursor: pointer;
          margin-right: 6px;
          margin-bottom: 6px;
        }
        input, textarea {
          width: 100%;
          background: #111;
          color: white;
          border: 1px solid #333;
          border-radius: 12px;
          padding: 12px;
          margin-top: 8px;
          margin-bottom: 12px;
          box-sizing: border-box;
        }
        textarea {
          min-height: 100px;
          resize: vertical;
        }
        .muted {
          color: #a8a8a8;
        }
        .accepted {
          color: #8cff9d;
          font-weight: 700;
        }
        .rejected {
          color: #ff8d8d;
          font-weight: 700;
        }
        .pending {
          color: #ffd36e;
          font-weight: 700;
        }
      </style>
    </head>
    <body>
      <div class="wrap">
        <div class="card">
          <h1>관리자 페이지</h1>
          <p class="muted">가입 신청 관리 / IP 차단 / 사이트 문구 수정</p>
          <button onclick="loadAll()">새로고침</button>
        </div>

        <div class="card">
          <h2>가입 신청 목록</h2>
          <div id="applications">불러오는 중...</div>
        </div>

        <div class="card">
          <h2>차단된 IP</h2>
          <input id="banIpInput" placeholder="차단할 IP 입력" />
          <button onclick="banIp()">IP 차단</button>
          <div id="bannedIps" style="margin-top:16px;">불러오는 중...</div>
        </div>

        <div class="card">
          <h2>사이트 문구 수정</h2>
          <label>메인 설명</label>
          <textarea id="homeDescription"></textarea>
          <label>가입 신청 설명</label>
          <textarea id="applyDescription"></textarea>
          <button onclick="saveSettings()">저장</button>
          <p id="settingsMessage" class="muted"></p>
        </div>
      </div>

      <script>
        async function loadApplications() {
          const wrap = document.getElementById("applications");

          try {
            const res = await fetch("/api/applications");
            const data = await res.json();

            if (!res.ok) {
              wrap.innerHTML = "<p>" + (data.message || "불러오기 실패") + "</p>";
              return;
            }

            if (!Array.isArray(data) || data.length === 0) {
              wrap.innerHTML = "<p>아직 신청자가 없습니다.</p>";
              return;
            }

            const rows = data.map((item, index) => {
              const statusClass = item.status === "accepted"
                ? "accepted"
                : item.status === "rejected"
                ? "rejected"
                : "pending";

              return \`
                <tr>
                  <td>\${index + 1}</td>
                  <td>\${item.playerName}</td>
                  <td>\${item.ip}</td>
                  <td class="\${statusClass}">\${item.status}</td>
                  <td>\${new Date(item.createdAt).toLocaleString("ko-KR")}</td>
                  <td>
                    <button onclick="updateStatus('\${item.id}', 'accepted')">수락</button>
                    <button onclick="updateStatus('\${item.id}', 'rejected')">거절</button>
                    <button onclick="banByIp('\${item.ip}')">IP 차단</button>
                  </td>
                </tr>
              \`;
            }).join("");

            wrap.innerHTML = \`
              <table>
                <thead>
                  <tr>
                    <th>번호</th>
                    <th>닉네임</th>
                    <th>IP</th>
                    <th>상태</th>
                    <th>신청 시간</th>
                    <th>관리</th>
                  </tr>
                </thead>
                <tbody>\${rows}</tbody>
              </table>
            \`;
          } catch {
            wrap.innerHTML = "<p>불러오기 실패</p>";
          }
        }

        async function updateStatus(id, status) {
          const res = await fetch("/api/admin/application-status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, status })
          });

          const data = await res.json();
          alert(data.message || "처리 완료");
          loadApplications();
        }

        async function banIp() {
          const ip = document.getElementById("banIpInput").value.trim();
          if (!ip) return alert("IP를 입력해주세요.");

          const res = await fetch("/api/admin/ban-ip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ip })
          });

          const data = await res.json();
          alert(data.message || "완료");
          document.getElementById("banIpInput").value = "";
          loadBannedIps();
        }

        async function banByIp(ip) {
          const res = await fetch("/api/admin/ban-ip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ip })
          });

          const data = await res.json();
          alert(data.message || "완료");
          loadBannedIps();
        }

        async function unbanIp(ip) {
          const res = await fetch("/api/admin/unban-ip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ip })
          });

          const data = await res.json();
          alert(data.message || "완료");
          loadBannedIps();
        }

        async function loadBannedIps() {
          const wrap = document.getElementById("bannedIps");

          try {
            const res = await fetch("/api/admin/banned-ips");
            const data = await res.json();

            if (!res.ok) {
              wrap.innerHTML = "<p>" + (data.message || "불러오기 실패") + "</p>";
              return;
            }

            if (!Array.isArray(data) || data.length === 0) {
              wrap.innerHTML = "<p>차단된 IP가 없습니다.</p>";
              return;
            }

            wrap.innerHTML = data.map(ip => \`
              <div style="margin-bottom:8px;">
                <span>\${ip}</span>
                <button onclick="unbanIp('\${ip}')">차단 해제</button>
              </div>
            \`).join("");
          } catch {
            wrap.innerHTML = "<p>불러오기 실패</p>";
          }
        }

        async function loadSettings() {
          const res = await fetch("/api/settings");
          const data = await res.json();

          document.getElementById("homeDescription").value = data.homeDescription || "";
          document.getElementById("applyDescription").value = data.applyDescription || "";
        }

        async function saveSettings() {
          const homeDescription = document.getElementById("homeDescription").value;
          const applyDescription = document.getElementById("applyDescription").value;
          const message = document.getElementById("settingsMessage");

          const res = await fetch("/api/admin/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ homeDescription, applyDescription })
          });

          const data = await res.json();
          message.textContent = data.message || "저장 완료";
        }

        function loadAll() {
          loadApplications();
          loadBannedIps();
          loadSettings();
        }

        loadAll();
      </script>
    </body>
    </html>
  `);
});

app.listen(PORT, () => {
  console.log("서버 실행 중: http://localhost:" + PORT);
});