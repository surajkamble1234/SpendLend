import { useEffect, useState } from "react";
import RegisterPage from "./components/RegisterPage.jsx";
import LoginPage from "./components/LoginPage.jsx";
import DashboardPage from "./components/DashboardPage.jsx";
import ProfilePage from "./components/ProfilePage.jsx";
import GroupsPage from "./components/GroupsPage.jsx";
import GroupDetailsPage from "./components/GroupDetailsPage.jsx";
import ExpensesPage from "./components/ExpensesPage.jsx";
import PersonalFinancePage from "./components/PersonalFinancePage.jsx";
import DashboardLayout from "./components/layout/DashboardLayout.jsx";
import { getToken, clearAuth, getUser } from "./utils/authStorage.js";

const PROTECTED_PAGES = ["dashboard", "groups", "groupDetails", "expenses", "personal-finance", "profile"];
const AUTH_PAGES = ["login", "register"];

function App() {
  const [page, setPage] = useState(getToken() ? "dashboard" : "login");
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [groupsMessage, setGroupsMessage] = useState("");

  useEffect(() => {
    const timer = setInterval(() => {
      const token = getToken();

      setPage((currentPage) => {
        if (!token && PROTECTED_PAGES.includes(currentPage)) {
          return "login";
        }

        if (token && AUTH_PAGES.includes(currentPage)) {
          return "dashboard";
        }

        return currentPage;
      });
    }, 500);

    return () => clearInterval(timer);
  }, []);

  function goToLogin() {
    setPage("login");
  }

  function goToRegister() {
    setPage("register");
  }

  function goToDashboard() {
    setPage("dashboard");
  }

  function goToProfile() {
    setPage("profile");
  }

  function goToGroups(message = "") {
    setSelectedGroupId(null);
    setGroupsMessage(message);
    setPage("groups");
  }

  function goToGroupDetails(groupId) {
    setSelectedGroupId(groupId);
    setGroupsMessage("");
    setPage("groupDetails");
  }

  function goToExpenses(groupId) {
    if (groupId === undefined || groupId === null || groupId === "") {
      goToGroups("Select a group first to view its expenses.");
      return;
    }

    setSelectedGroupId(groupId);
    setGroupsMessage("");
    setPage("expenses");
  }

  function goToPersonalFinance() {
    setGroupsMessage("");
    setPage("personal-finance");
  }

  function handleLogout() {
    clearAuth();
    setSelectedGroupId(null);
    setGroupsMessage("");
    setPage("login");
  }

  function handleAuthExpired() {
    clearAuth();
    setSelectedGroupId(null);
    setGroupsMessage("");
    setPage("login");
  }

  function handleNavigate(nextPage) {
    if (nextPage === "dashboard") {
      goToDashboard();
      return;
    }

    if (nextPage === "groups") {
      goToGroups();
      return;
    }

    if (nextPage === "expenses") {
      if (selectedGroupId === null) {
        goToGroups("Select a group first to view its expenses.");
        return;
      }
      goToExpenses(selectedGroupId);
      return;
    }

    if (nextPage === "personal-finance") {
      goToPersonalFinance();
      return;
    }

    if (nextPage === "profile") {
      goToProfile();
      return;
    }

    if (nextPage === "logout") {
      handleLogout();
    }
  }

  if (PROTECTED_PAGES.includes(page)) {
    return (
      <DashboardLayout
        page={page}
        user={getUser()}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
      >
        {page === "dashboard" && (
          <DashboardPage
            onNavigate={handleNavigate}
            onAuthExpired={handleAuthExpired}
          />
        )}

        {page === "groups" && (
          <GroupsPage
            onBackToProfile={goToProfile}
            onAuthExpired={handleAuthExpired}
            onViewGroup={goToGroupDetails}
            notice={groupsMessage}
            onNoticeClear={() => setGroupsMessage("")}
          />
        )}

        {page === "groupDetails" && selectedGroupId !== null && (
          <GroupDetailsPage
            groupId={selectedGroupId}
            onBackToGroups={goToGroups}
            onAuthExpired={handleAuthExpired}
            onViewExpenses={goToExpenses}
          />
        )}

        {page === "expenses" && (
          <ExpensesPage
            groupId={selectedGroupId}
            onBackToGroup={
              selectedGroupId !== null
                ? () => goToGroupDetails(selectedGroupId)
                : undefined
            }
            onBackToGroups={() => goToGroups()}
            onAuthExpired={handleAuthExpired}
          />
        )}

        {page === "personal-finance" && (
          <PersonalFinancePage onAuthExpired={handleAuthExpired} />
        )}

        {page === "profile" && (
          <ProfilePage onLogout={handleLogout} onViewGroups={goToGroups} />
        )}
      </DashboardLayout>
    );
  }

  if (page === "register") {
    return <RegisterPage onSwitchToLogin={goToLogin} />;
  }

  return (
    <LoginPage
      onSwitchToRegister={goToRegister}
      onLoginSuccess={goToDashboard}
    />
  );
}

export default App;
