import { NavLink } from "react-router-dom";

const NAV_ITEMS = [
  { to: "/", label: "Monthly Dashboard", end: true },
  { to: "/daily-entry", label: "Daily Data Entry", end: false },
  { to: "/additional-expenses", label: "Additional Expenses", end: false },
  { to: "/reports", label: "Monthly PDF Reports", end: false },
];

export default function Sidebar({ isOpen, onClose }) {
  return (
    <>
      <div
        className={`sidebar-overlay ${isOpen ? "open" : ""}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className={`sidebar ${isOpen ? "open" : ""}`} aria-label="Primary Navigation">
        <div className="sidebar-brand">
          <img
            src="/logo.png"
            alt="SRI ANNOOR AMMAN TRANSPORT MINI BUS"
            className="brand-logo"
          />
          <div>
            <div className="brand-title">SRI ANNOOR AMMAN</div>
            <div className="brand-subtitle">TRANSPORT MINI BUS</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onClose}
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
            >
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          SRI ANNOOR AMMAN TRANSPORT MINI BUS
          <br />
          Currency: INR (&#8377;)
        </div>
      </aside>
    </>
  );
}
