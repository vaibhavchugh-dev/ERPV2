import * as React from "react";
import { BrowserRouter as Router, Switch, Route } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import { Login } from "./Login/Login";
import { Logout } from "./Login/Logout";
import { Signup } from "./Signup/Signup";
import { ChangePassword } from "./Login/ChangePassword";
import { UnderMaintenance } from "./Login/UnderMaintenance";
import { useSettingsSafe } from "./Common/Contexts/SettingsContext";
import { installGlobalEscapeToClose } from "./Common/Utils/escapeToClose";
import { preloadShell } from "./Common/preloadShell";
import "./App.scss";
import moment from "moment-timezone";

if (localStorage.getItem("token")) {
  preloadShell();
}

const ProtectedLayout = React.lazy(() =>
  import("./Common/Components/ProtectedLayout").then((m) => ({ default: m.ProtectedLayout }))
);
const VendorProtectedLayout = React.lazy(() => import("./VendorPortal/VendorProtectedLayout"));
const CustomerProtectedLayout = React.lazy(() => import("./CustomerPortal/CustomerProtectedLayout"));
const SupportProtectedLayout = React.lazy(() => import("./SupportStaff/SupportProtectedLayout"));

const RouteFallback: React.FC = () => (
  <div className="page-loading" role="status" style={{ minHeight: "100vh" }}>
    <div className="loading-spinner" />
    <p>Loading…</p>
  </div>
);

const AppContent: React.FC = () => {
  const settings = useSettingsSafe();

  React.useEffect(() => {
    const timezone = settings?.timezone || "America/New_York";
    moment.tz.setDefault(timezone);
  }, [settings?.timezone]);

  React.useEffect(() => installGlobalEscapeToClose(), []);

  return (
    <div>
      <ToastContainer
        position="bottom-right"
        autoClose={3000}
        hideProgressBar={false}
        newestOnTop={false}
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
      />
      <Router>
        <React.Suspense fallback={<RouteFallback />}>
          <Switch>
            <Route exact path="/login" component={Login} />
            <Route exact path="/signup" component={Signup} />
            <Route exact path="/logout" component={Logout} />
            <Route exact path="/change-password" component={ChangePassword} />
            <Route exact path="/Under-Maintenance" component={UnderMaintenance} />
            <Route path="/vendor" component={VendorProtectedLayout} />
            <Route path="/customer/:tenantCode" component={CustomerProtectedLayout} />
            <Route path="/support" component={SupportProtectedLayout} />
            <Route path="/" component={ProtectedLayout} />
          </Switch>
        </React.Suspense>
      </Router>
    </div>
  );
};

const App: React.FC = () => {
  return <AppContent />;
};

export default App;
