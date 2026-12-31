import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import { loginUser as apiLogin, registerUser as apiRegister, getMe as apiGetMe, logoutUser as apiLogout } from "@/services/frontend/auth";
import { clearSessionToken } from "@/lib/api-client";
import { addNotification } from "./notificationSlice";

export const registerUser = createAsyncThunk(
  "user/register",
  async (userData, { rejectWithValue }) => {
    try {
      const data = await apiRegister(userData);
      return data;
    } catch (error) {
      const message =
        error.response?.data?.message ||
        error.response?.data?.error ||
        error.message ||
        "Registration failed";
      return rejectWithValue(message);
    }
  }
);

export const loginUser = createAsyncThunk(
  "user/login",
  async (credentials, { rejectWithValue }) => {
    try {
      const data = await apiLogin(credentials);
      return data;
    } catch (error) {
      const data = error.response?.data;
      const message =
        data?.message ||
        data?.error ||
        error.message ||
        "Invalid credentials";
      if (data?.code === "DEVICE_LIMIT_REACHED") {
        return rejectWithValue({
          message,
          code: data.code,
          maxDevices: data.maxDevices || 1,
          activeSessions: data.activeSessions || [],
        });
      }
      return rejectWithValue(message);
    }
  }
);

export const loadUser = createAsyncThunk(
  "user/load",
  async (_, { rejectWithValue, dispatch }) => {
    try {
      const data = await apiGetMe();
      return data.user || data;
    } catch (error) {
      const data = error.response?.data;
      if (data?.code === "SESSION_REVOKED") {
        clearSessionToken();
        dispatch(
          addNotification({
            type: "warning",
            message:
              data?.message ||
              "You were logged out because your account was signed in on another device.",
            duration: 6000,
          })
        );
      }
      return rejectWithValue(
        data?.message ||
        data?.error ||
        "Failed to load user profile"
      );
    }
  }
);

export const logoutUser = createAsyncThunk(
  "user/logout",
  async (_, { rejectWithValue }) => {
    try {
      await apiLogout();
      return true;
    } catch (error) {
      return rejectWithValue(error.message || "Failed to log out");
    }
  }
);

const initialState = {
  user: null,
  token: null,
  loading: false,
  isAuthenticated: false,
  error: null,
};

const userSlice = createSlice({
  name: "user",
  initialState,
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
    resetUser: (state) => {
      state.user = null;
      state.token = null;
      state.isAuthenticated = false;
      state.loading = false;
      state.error = null;
    },
    setUser: (state, action) => {
      state.user = action.payload;
      state.isAuthenticated = !!action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(registerUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload.user || null;
        state.token = action.payload.token || null;
        state.isAuthenticated = !!action.payload.user;
        state.error = null;
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })

      .addCase(loginUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload.user || null;
        state.token = action.payload.token || null;
        state.isAuthenticated = !!action.payload.user;
        state.error = null;
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.loading = false;
        const payload = action.payload;
        state.error =
          typeof payload === "string"
            ? payload
            : payload?.message || "Invalid credentials";
      })

      .addCase(loadUser.pending, (state) => {
        state.loading = true;
      })
      .addCase(loadUser.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload;
        state.isAuthenticated = !!action.payload;
      })
      .addCase(loadUser.rejected, (state) => {
        state.loading = false;
        state.user = null;
        state.isAuthenticated = false;
      })

      .addCase(logoutUser.fulfilled, (state) => {
        state.user = null;
        state.token = null;
        state.isAuthenticated = false;
        state.loading = false;
        state.error = null;
      });
  },
});

export const { clearError, resetUser, setUser } = userSlice.actions;
export default userSlice.reducer;
