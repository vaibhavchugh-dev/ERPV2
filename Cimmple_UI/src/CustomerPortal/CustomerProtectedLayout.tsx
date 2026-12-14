import React from "react";
import { Route, Switch, Redirect, useParams } from "react-router-dom";
import { CustomerLogin } from "./CustomerLogin";
import { CustomerSignup } from "./CustomerSignup";
import CustomerPortalHome from "./CustomerPortalHome";

const CustomerProtectedLayout: React.FC = () => {
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const isAuthenticated = localStorage.getItem("customerToken") !== null;
  const base = `/customer/${tenantCode || ""}`;

  return (
    <Switch>
      <Route exact path="/customer/:tenantCode/login" component={CustomerLogin} />
      <Route exact path="/customer/:tenantCode/signup" component={CustomerSignup} />
      <Route
        path="/customer/:tenantCode"
        render={() =>
          isAuthenticated ? (
            <CustomerPortalHome tenantCode={tenantCode} />
          ) : (
            <Redirect to={`${base}/login`} />
          )
        }
      />
      <Redirect to="/customer" />
    </Switch>
  );
};

export default CustomerProtectedLayout;
